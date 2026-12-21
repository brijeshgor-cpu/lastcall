// Journey planning engine: finds the last viable complete rail journey from a point to a station.
//
// Why not just ask TfL for "the last train"? The Journey Planner has no such query, and its
// `timeAdjustments.latest` link is only a hint. So we search the service night ourselves:
//   1. probe "departing now"              → is any rail journey possible?
//   2. probe near the end of the night    → is there continuous overnight service (Night Tube)?
//   3. binary-search the last time a probe still returns a same-night rail journey
//   4. step forward from the latest found journey until nothing later comes back
//   5. repeat a short focused search from other nearby stations (with routed walks)
//   6. drop non-viable connections, apply live line status, rank by latest leave time
import * as tfl from './tfl.js';
import { CONFIG } from './config.js';
import { serviceNight, fmtTime } from './time.js';
import { normaliseJourney, withAccessWalk } from './journey-model.js';
import { deadlineFor } from './deadline.js';

const MIN = 60_000;
export const PACE = {
  relaxed: { tfl: 'Slow', mPerMin: 65, label: 'Relaxed' },
  normal: { tfl: 'Average', mPerMin: 80, label: 'Normal' },
  brisk: { tfl: 'Fast', mPerMin: 95, label: 'Brisk' },
};
const BLOCKING = new Set([1, 2, 16]);           // Closed, Suspended, Not Running
const PARTIAL = new Set([3, 4, 5, 11, 15]);     // Part Suspended, Planned/Part Closure, Part Closed, Diverted
const DELAY = new Set([6, 7, 9, 17]);           // Severe, Reduced, Minor delays, Issues reported
const PREDICTABLE = new Set(['tube', 'dlr', 'overground', 'elizabeth-line', 'tram']);

export async function planLastJourney({ origin, dest, prefs, now = Date.now(), api = tfl, onProgress = () => {} }) {
  const sn = serviceNight(now);
  const pace = PACE[prefs.pace] || PACE.normal;
  const { maxWalkMin, searchM } = walkLimits(prefs);
  const jOpts = { walkingSpeed: pace.tfl, stepFree: prefs.stepFree, maxWalkingMinutes: maxWalkMin };
  const from = `${origin.lat.toFixed(5)},${origin.lon.toFixed(5)}`;
  const collected = new Map();
  const log = [];
  const notes = [];
  let calls = 0;

  // A failed search step counts as "nothing found". That can only make the deadline earlier (safe),
  // never later, and the result carries a note saying so.
  let degraded = false;
  async function safeProbe(fromId, T, walk = null) {
    try { return await probe(fromId, T, walk); }
    catch (e) { if (e?.kind === 'rate') throw e; degraded = true; return []; }
  }

  async function probe(fromId, T, walk = null) {
    calls++;
    const raw = await api.journeys(fromId, dest.icsId, T, jOpts);
    const list = [];
    for (const r of raw.journeys || []) {
      let j = normaliseJourney(r);
      if (!j || !j.viable) continue;
      if (j.changes > prefs.maxChanges) continue;
      if (j.firstDep >= sn.end) continue;                         // belongs to the next service day
      // A first train is useless if a required connection has already stopped for the night:
      // planners will happily return "wait at the interchange until the first train tomorrow".
      if (j.legs.some((l) => !l.isWalk && l.dep >= sn.end)) continue;
      if (j.connections.some((c) => c.waitMin > CONFIG.maxConnectionWaitMin)) continue;
      if (j.firstDep > T + CONFIG.serviceGapMin * MIN) continue;  // nothing near this time
      if (walk) j = withAccessWalk(j, walk);
      j.origin = walk ? 'station' : 'location';
      list.push(j);
      const prev = collected.get(j.key);
      if (!prev || j.accessWalkMin < prev.accessWalkMin) collected.set(j.key, j);
    }
    log.push({ from: fromId, at: fmtTime(T), found: list.length, latest: list.length ? fmtTime(Math.max(...list.map((x) => x.firstDep))) : null });
    return list;
  }

  // Round 1 (parallel): now, ~02:30 and shortly before the night ends.
  onProgress('Checking services from your location');
  const lateProbe = sn.end - CONFIG.overnightProbeBeforeEndMin * MIN;
  const midProbe = sn.end - 2 * 60 * MIN;
  const nightCheck = lateProbe > now + 30 * MIN;
  const [p0, pEnd, pMid] = await Promise.all([
    probe(from, now),
    nightCheck ? safeProbe(from, lateProbe) : Promise.resolve([]),
    nightCheck && midProbe > now ? safeProbe(from, midProbe) : Promise.resolve(null),
  ]);
  if (!p0.length) return missedResult();
  // Continuous overnight service (e.g. Night Tube): both late probes still find same-night trains.
  if (nightCheck && pEnd.length && (pMid === null || pMid.length)) {
    // Night service runs all night, but often on a slower route (e.g. Night Tube instead of the line
    // you'd normally take). Find when the quicker route stops, so you can choose to catch it.
    onProgress('Checking when your quicker route ends');
    let fast = null;
    try { fast = await fasterRouteEnds(p0, pEnd, pMid); } catch (e) { if (e?.kind === 'rate') throw e; }
    return overnightResult(fast);
  }

  // k-ary search (3 parallel probes per round) for the last probe time that still yields a
  // same-night rail journey. Bracket shrinks 4× per round.
  onProgress('Finding your last train');
  let lo = now; let hi = Math.max(nightCheck && pMid && !pMid.length ? midProbe : lateProbe, now + MIN);
  while (hi - lo > CONFIG.searchResolutionMin * MIN) {
    const step = (hi - lo) / 4;
    const pts = [1, 2, 3].map((k) => lo + Math.round((k * step) / MIN) * MIN);
    const rs = await Promise.all(pts.map((t) => safeProbe(from, t)));
    let newLo = lo; let newHi = hi;
    for (let k = 0; k < 3; k++) { if (rs[k].length) newLo = pts[k]; else { newHi = pts[k]; break; } }
    if (newLo === lo && newHi === hi) break;
    lo = newLo; hi = newHi;
  }

  // Step forward from the latest leave time found until the planner returns nothing later.
  for (let i = 0; i < CONFIG.refineSteps; i++) {
    const latest = latestBy(collected, 'start');
    const before = latestBy(collected, 'firstDep').firstDep;
    await safeProbe(from, latest.start + MIN);
    if (latestBy(collected, 'firstDep').firstDep <= before) break;
  }

  // Alternative departure stations (a further station can have a later last train).
  onProgress('Comparing nearby stations');
  await compareStations().catch((e) => notes.push(`Nearby station comparison incomplete: ${e.message}`));

  onProgress('Checking line status');
  const ctx = { prefs, now, api, notes };
  const ranked = await rankWithStatus([...collected.values()], ctx);
  if (!ranked.length) return missedResult();
  const primary = ranked[0];
  await confirmLive(primary, ctx).catch(() => {});
  if (degraded) notes.push('TfL was slow to answer some searches, so a later train may exist. Refresh in a minute to check.');
  return {
    kind: 'last', serviceNight: sn, primary, alternatives: pickAlternatives(ranked), candidates: ranked,
    searchedAt: Date.now(), calls, log, notes,
  };

  // ---------- helpers (closures over search state) ----------

  async function compareStations() {
    const latestDep = latestBy(collected, 'firstDep').firstDep;
    const used = new Set([...collected.values()].map((j) => normName(j.departureStation.name)));
    const near = (await api.nearbyStations(origin.lat, origin.lon, searchM))
      .filter((s) => !used.has(normName(s.name)))
      .sort((a, b) => a.straightLineM - b.straightLineM)
      .slice(0, CONFIG.maxAltStations);
    await Promise.all(near.map(async (s) => {
      let walk = null;
      try { walk = await api.walkRoute(from, s.icsId, now, pace.tfl); } catch { /* fall through */ }
      if (!walk) {
        walk = { durationMin: Math.ceil((s.straightLineM * 1.35) / pace.mPerMin), distanceM: Math.round(s.straightLineM * 1.35), steps: [], approximate: true };
        notes.push(`Walking route to ${s.name} unavailable; using an approximate estimate.`);
      }
      if (walk.durationMin > maxWalkMin * 1.1) return;
      let T = Math.max(now + walk.durationMin * MIN, latestDep - 45 * MIN);
      for (let i = 0; i < 3; i++) {
        const r = await safeProbe(s.icsId, T, walk);
        if (!r.length) break;
        T = Math.max(...r.map((j) => j.firstDep)) + MIN;
      }
    }));
  }

  async function fasterRouteEnds(pNow, pLate, pMidList) {
    const mins = (j) => (j.arrival - j.start) / MIN;
    const best = (list) => (list.length ? Math.min(...list.map(mins)) : Infinity);
    const dayMin = best(pNow); const nightMin = best(pLate);
    // Only worth a warning if the all-night route is clearly slower: 10+ min and 20%+ longer.
    if (!Number.isFinite(dayMin) || !Number.isFinite(nightMin) || nightMin - dayMin < Math.max(10, dayMin * 0.2)) return null;
    const limit = dayMin + (nightMin - dayMin) / 2;
    const isFast = (j) => mins(j) <= limit;
    const hasFast = (list) => (list || []).some(isFast);
    // Same k-ary search as the last train, for the last time a quick journey still comes back.
    let lo = now; let hi = lateProbe;
    if (pMidList && hasFast(pMidList)) lo = midProbe; else if (pMidList) hi = midProbe;
    while (hi - lo > CONFIG.searchResolutionMin * MIN) {
      const step = (hi - lo) / 4;
      const pts = [1, 2, 3].map((k) => lo + Math.round((k * step) / MIN) * MIN);
      const rs = await Promise.all(pts.map((t) => safeProbe(from, t)));
      let newLo = lo; let newHi = hi;
      for (let k = 0; k < 3; k++) { if (hasFast(rs[k])) newLo = pts[k]; else { newHi = pts[k]; break; } }
      if (newLo === lo && newHi === hi) break;
      lo = newLo; hi = newHi;
    }
    for (let i = 0; i < CONFIG.refineSteps; i++) {
      const quick = [...collected.values()].filter(isFast);
      const before = Math.max(...quick.map((j) => j.firstDep));
      await safeProbe(from, Math.max(...quick.map((j) => j.start)) + MIN);
      if (Math.max(...[...collected.values()].filter(isFast).map((j) => j.firstDep)) <= before) break;
      onProgress('Checking when your quicker route ends');
    }
    const ranked = await rankWithStatus([...collected.values()].filter(isFast), { prefs, now, api, notes });
    const journey = ranked[0];
    if (!journey) return null;
    // The all-night route you'd be left with: the quickest journey late in the night (e.g. Night Tube).
    const after = pLate.slice().sort((a, b) => mins(a) - mins(b))[0];
    const lineNames = (j) => [...new Set(j.legs.filter((l) => !l.isWalk).map((l) => l.lineName).filter(Boolean))];
    return {
      journey, fastMin: Math.round(mins(journey)), nightMin: Math.round(mins(after)), extraMin: Math.round(mins(after) - mins(journey)),
      nightLines: lineNames(after), fastLines: lineNames(journey), candidates: ranked, alternatives: pickAlternatives(ranked),
    };
  }

  function overnightResult(fast = null) {
    const next = [...collected.values()].filter((j) => j.firstDep < now + 120 * MIN)
      .map((j) => ({ ...j, deadline: deadlineFor(j, prefs) })).filter((j) => j.deadline.latestPhysical > now)
      .sort((a, b) => a.deadline.leave - b.deadline.leave).slice(0, 4);
    return { kind: 'overnight', serviceNight: sn, next, fast, searchedAt: Date.now(), calls, log, notes };
  }

  function missedResult() {
    return { kind: 'missed', serviceNight: sn, searchedAt: Date.now(), calls, log, notes };
  }
}

// ---------- shared ranking helpers ----------

async function rankWithStatus(list, { prefs, now, api, notes }) {
  const withD = list.map((j) => ({ ...j, deadline: deadlineFor(j, prefs) }))
    .filter((j) => j.deadline.latestPhysical > now)
    .filter((j) => j.origin === 'location' || j.accessWalkMin - (j.stationAccessMin || 0) <= walkLimits(prefs).maxWalkMin * 1.1);
  withD.sort(compareJourneys);
  const top = withD.slice(0, 8);
  const lineIds = [...new Set(top.flatMap((j) => j.lines).filter((id) => id && !/^N?\d/.test(id)))];
  let statuses = [];
  try { statuses = await api.lineStatus(lineIds); } catch (e) { notes.push('Live line status unavailable; showing timetable data only.'); }
  const byLine = new Map(statuses.map((s) => [s.id, s]));
  const out = [];
  for (const j of withD) {
    const extra = []; let blocked = false;
    for (const id of j.lines) {
      const st = byLine.get(id); if (!st) continue;
      for (const ls of st.lineStatuses || []) {
        if (!coversJourney(ls, j)) continue;
        const sev = ls.statusSeverity; const text = ls.reason || `${st.name}: ${ls.statusSeverityDescription}`;
        if (BLOCKING.has(sev)) { blocked = true; extra.push({ kind: 'closure', line: st.name, text }); }
        else if (PARTIAL.has(sev)) extra.push({ kind: 'partial', line: st.name, text });
        else if (DELAY.has(sev)) extra.push({ kind: 'delay', line: st.name, text });
      }
    }
    if (blocked) continue;
    out.push({ ...j, warnings: dedupe([...j.warnings, ...extra]), statusCheckedAt: statuses.length ? Date.now() : 0 });
  }
  return out;
}

async function confirmLive(j, { now, api }) {
  const leg = j.firstLeg;
  if (!PREDICTABLE.has(leg.mode) || !leg.from.id || leg.dep - now > 35 * MIN) return;
  const preds = await api.arrivals(leg.from.id);
  const match = (preds || []).filter((p) => !leg.lineId || p.lineId === leg.lineId)
    .find((p) => Math.abs(Date.parse(p.expectedArrival) - leg.dep) <= 3 * MIN);
  j.live = { firstConfirmed: !!match, checkedAt: Date.now(), platform: match?.platformName || '', expected: match ? Date.parse(match.expectedArrival) : null };
}


/**
 * Plan for a chosen leave time ("I'll leave at 22:30"). Finds rail journeys you can still catch
 * if you leave at `at` with your buffer intact, and recommends the one that gets you home first.
 * Returns { kind: 'at' } or { kind: 'tooLate' } when no same-night rail journey remains from that time.
 */
export async function planAtTime({ origin, dest, prefs, at, now = Date.now(), api = tfl, onProgress = () => {} }) {
  const sn = serviceNight(at);
  const pace = PACE[prefs.pace] || PACE.normal;
  const jOpts = { walkingSpeed: pace.tfl, stepFree: prefs.stepFree, maxWalkingMinutes: walkLimits(prefs).maxWalkMin };
  const from = `${origin.lat.toFixed(5)},${origin.lon.toFixed(5)}`;
  const notes = [];
  const slack = prefs.bufferMin + (prefs.eventMode ? prefs.eventAllowanceMin : 0);
  onProgress(`Checking trains from ${fmtTime(at)}`);
  // Ask TfL as if leaving after the buffer, so every journey returned keeps the buffer intact.
  const raw = await api.journeys(from, dest.icsId, at + slack * MIN, jOpts);
  const list = [];
  for (const r of raw.journeys || []) {
    const j = normaliseJourney(r);
    if (!j || !j.viable || j.changes > prefs.maxChanges) continue;
    if (j.firstDep >= sn.end || j.legs.some((l) => !l.isWalk && l.dep >= sn.end)) continue;
    if (j.connections.some((c) => c.waitMin > CONFIG.maxConnectionWaitMin)) continue;
    if (j.firstDep > at + (slack + CONFIG.serviceGapMin) * MIN) continue;
    j.origin = 'location';
    const d = deadlineFor(j, prefs);
    if (d.leave < at - MIN) continue; // would need you to leave before your chosen time
    list.push(j);
  }
  if (!list.length) return { kind: 'tooLate', at, serviceNight: sn, searchedAt: Date.now(), notes };
  onProgress('Checking line status');
  const ctx = { prefs, now, api, notes };
  const ranked = (await rankWithStatus(list, ctx)).sort(compareArrival);
  if (!ranked.length) return { kind: 'tooLate', at, serviceNight: sn, searchedAt: Date.now(), notes, blocked: true };
  const withAt = ranked.map((j) => ({ ...j, deadline: atDeadline(j.deadline, at) }));
  const primary = withAt[0];
  await confirmLive(primary, ctx).catch(() => {});
  return { kind: 'at', at, serviceNight: sn, primary, alternatives: pickAtAlternatives(withAt), candidates: withAt, searchedAt: Date.now(), calls: 1, notes };
}

/** Countdown to the chosen time; the buffer-safe latest leave for that train is kept as slack. */
export function atDeadline(d, at) {
  return { ...d, leave: at, latestLeave: d.leave };
}

/** Earliest arrival first; near-ties go to fewer changes, then less walking. */
export function compareArrival(a, b) {
  const d = a.arrival - b.arrival;
  if (Math.abs(d) > 3 * MIN) return d;
  if (a.changes !== b.changes) return a.changes - b.changes;
  if (Math.abs(a.accessWalkM - b.accessWalkM) > 200) return a.accessWalkM - b.accessWalkM;
  return d || a.firstDep - b.firstDep;
}

export function pickAtAlternatives(ranked) {
  const rec = ranked[0];
  const out = [{ tag: 'recommended', label: 'Recommended', j: rec }];
  const add = (tag, label, j) => { if (j && !out.some((o) => o.j.key === j.key)) out.push({ tag, label, j }); };
  add('fewerChanges', 'Fewer changes', [...ranked].sort((a, b) => a.changes - b.changes || a.arrival - b.arrival)[0]);
  add('lessWalking', 'Less walking', [...ranked].sort((a, b) => a.accessWalkM - b.accessWalkM)[0]);
  add('later', 'Later train', [...ranked].sort((a, b) => b.firstDep - a.firstDep)[0]);
  for (const o of out) {
    const n = [];
    const arr = Math.round((o.j.arrival - rec.arrival) / MIN);
    if (arr > 0) n.push(`Arrives ${arr} min later.`);
    if (o.j.changes < rec.changes) n.push(`${rec.changes - o.j.changes} fewer change${rec.changes - o.j.changes > 1 ? 's' : ''}.`);
    if (o.j.accessWalkM < rec.accessWalkM - 200) n.push(`About ${Math.round((rec.accessWalkM - o.j.accessWalkM) / 10) * 10} m less walking.`);
    o.note = n.join(' ');
  }
  return out.slice(0, 4);
}

/** Night bus and mixed bus + rail options (used when no rail journey remains, or on request). */
export async function planNightOptions({ origin, dest, prefs, now = Date.now(), api = tfl }) {
  const pace = PACE[prefs.pace] || PACE.normal;
  const from = `${origin.lat.toFixed(5)},${origin.lon.toFixed(5)}`;
  const raw = await api.journeys(from, dest.icsId, now, {
    modes: [...CONFIG.railModes, ...CONFIG.busModes, 'walking'], walkingSpeed: pace.tfl, stepFree: prefs.stepFree, cacheMs: 30_000,
  });
  const sn = serviceNight(now);
  return (raw.journeys || []).map((r) => normaliseJourney(r, { allowBus: true }))
    .filter((j) => j && j.viable)
    .map((j) => ({ ...j, deadline: deadlineFor(j, prefs), nextDay: j.firstDep >= sn.end }))
    .filter((j) => j.deadline.latestPhysical > now)
    .sort((a, b) => a.arrival - b.arrival)
    .slice(0, 4);
}

// ---------- pure helpers (exported for tests) ----------

/** Walking limit in minutes (the setting), and the matching search radius in metres at the user's pace. */
export function walkLimits(prefs) {
  const pace = PACE[prefs.pace] || PACE.normal;
  const maxWalkMin = prefs.maxWalkMin ?? Math.ceil((prefs.maxWalkM ?? 1600) / pace.mPerMin);
  return { maxWalkMin, searchM: Math.round(maxWalkMin * pace.mPerMin) };
}

export function compareJourneys(a, b) {
  const d = b.deadline.leave - a.deadline.leave;
  if (Math.abs(d) > CONFIG.similarDeadlineMin * MIN) return d;
  if (a.changes !== b.changes) return a.changes - b.changes;
  if (Math.abs(a.accessWalkM - b.accessWalkM) > 200) return a.accessWalkM - b.accessWalkM;
  const ma = Math.min(a.minMarginMin, 15); const mb = Math.min(b.minMarginMin, 15);
  if (ma !== mb) return mb - ma;
  return totalMin(a) - totalMin(b) || d;
}

export function totalMin(j) { return (j.arrival - (j.firstDep - j.accessWalkMin * MIN)) / MIN; }

export function reliability(j) {
  const delays = j.warnings.filter((w) => w.kind === 'delay' || w.kind === 'partial').length;
  const longWaits = j.connections.filter((c) => c.waitMin >= 20).length;
  return Math.min(j.minMarginMin, 15) - 4 * j.changes - 3 * delays - 3 * longWaits - (j.accessWalkApprox ? 2 : 0);
}

export function pickAlternatives(ranked) {
  // Recommended = ranked[0] (latest leave, tie-broken). "Stay out longer" = the absolute latest leave.
  const recommended = ranked[0];
  const stayLonger = ranked.reduce((a, b) => (b.deadline.leave > a.deadline.leave ? b : a), recommended);
  const pool = ranked.filter((j) => j.deadline.leave >= stayLonger.deadline.leave - 60 * MIN);
  const mostReliable = [...pool].sort((a, b) => reliability(b) - reliability(a))[0];
  const fastest = [...pool].sort((a, b) => totalMin(a) - totalMin(b))[0];
  const out = [{ tag: 'recommended', label: 'Recommended', j: recommended }];
  if (stayLonger.key !== recommended.key) out.push({ tag: 'stayLonger', label: 'Stay out longer', j: stayLonger });
  if (mostReliable && !out.some((o) => o.j.key === mostReliable.key)) out.push({ tag: 'mostReliable', label: 'Most reliable', j: mostReliable });
  if (fastest && !out.some((o) => o.j.key === fastest.key)) out.push({ tag: 'fastest', label: 'Fastest journey', j: fastest });
  // Explain trade-offs relative to the main recommendation.
  const minWalk = Math.min(...out.map((o) => o.j.accessWalkM));
  const minChanges = Math.min(...out.map((o) => o.j.changes));
  for (const o of out) {
    const notes = [];
    const diff = Math.round((o.j.deadline.leave - recommended.deadline.leave) / MIN);
    if (diff < 0) notes.push(`Leave ${-diff} min earlier than recommended.`);
    if (diff > 0) notes.push(`${diff} min more time out than recommended.`);
    const extraWalk = o.j.accessWalkM - minWalk;
    if (extraWalk > 400) notes.push(`About ${Math.round(extraWalk / 10) * 10} m more walking.`);
    if (o.j.changes > minChanges) notes.push(`${o.j.changes - minChanges} more change${o.j.changes - minChanges > 1 ? 's' : ''}.`);
    if (o.j.minMarginMin < 2) notes.push('Tight connection.');
    o.note = notes.join(' ');
  }
  return out.slice(0, 4);
}

function latestBy(map, field) { let best = null; for (const j of map.values()) if (!best || j[field] > best[field]) best = j; return best; }
function normName(n) { return (n || '').toLowerCase().replace(/\b(underground|rail|dlr|station|elizabeth line|overground)\b/g, '').replace(/[^a-z]/g, ''); }
function dedupe(ws) { const s = new Set(); return ws.filter((w) => { const k = w.kind + w.text; if (s.has(k)) return false; s.add(k); return true; }); }

function coversJourney(ls, j) {
  const vps = ls.validityPeriods || [];
  if (!vps.length) return true;
  return vps.some((v) => {
    const f = Date.parse(v.fromDate); const t = Date.parse(v.toDate);
    return (!Number.isFinite(f) || f <= j.arrival) && (!Number.isFinite(t) || t >= j.firstDep);
  });
}

/** First rail journey of the next service day (shown when the last train has gone). */
export async function planFirstTrain({ origin, dest, prefs, now = Date.now(), api = tfl }) {
  const sn = serviceNight(now);
  const pace = PACE[prefs.pace] || PACE.normal;
  const from = `${origin.lat.toFixed(5)},${origin.lon.toFixed(5)}`;
  const raw = await api.journeys(from, dest.icsId, Math.max(now, sn.end), { walkingSpeed: pace.tfl, stepFree: prefs.stepFree, cacheMs: 300_000 });
  const list = (raw.journeys || []).map((r) => normaliseJourney(r)).filter((j) => j && j.viable && j.changes <= prefs.maxChanges)
    .map((j) => ({ ...j, deadline: deadlineFor(j, prefs) })).filter((j) => j.deadline.latestPhysical > now)
    .sort((a, b) => a.firstDep - b.firstDep);
  return list[0] || null;
}
