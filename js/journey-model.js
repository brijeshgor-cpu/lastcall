// Normalises a raw TfL journey into the shape the engine and UI use, and validates connections.
import { parseTfl } from './time.js';
import { CONFIG } from './config.js';

const RAIL = new Set(CONFIG.railModes);
const MIN = 60_000;

function normLeg(l) {
  const mode = l.mode?.id || 'unknown';
  const ro = (l.routeOptions || [])[0] || {};
  const lineId = ro.lineIdentifier?.id || (mode === 'bus' ? ro.name : null) || null;
  const dep = parseTfl(l.departureTime);
  const sched = parseTfl(l.scheduledDepartureTime);
  return {
    mode,
    isRail: RAIL.has(mode),
    isBus: mode === 'bus',
    isWalk: mode === 'walking',
    lineId,
    lineName: ro.name || l.mode?.name || mode,
    direction: (ro.directions || [])[0] || '',
    isNightBus: mode === 'bus' && /^N\d/i.test(ro.name || ''),
    dep,
    arr: parseTfl(l.arrivalTime),
    delayMin: Number.isFinite(sched) && Number.isFinite(dep) ? Math.round((dep - sched) / MIN) : 0,
    durationMin: l.duration || 0,
    distanceM: l.distance || 0,
    summary: l.instruction?.summary || '',
    steps: (l.instruction?.steps || []).map((s) => `${s.descriptionHeading || ''} ${s.description || ''}`.trim()).filter(Boolean),
    from: { name: l.departurePoint?.commonName || '', id: l.departurePoint?.naptanId || l.departurePoint?.icsCode || '', platform: l.departurePoint?.platformName || '', lat: l.departurePoint?.lat, lon: l.departurePoint?.lon },
    to: { name: l.arrivalPoint?.commonName || '', id: l.arrivalPoint?.naptanId || '', platform: l.arrivalPoint?.platformName || '' },
    stops: (l.path?.stopPoints || []).length,
    disrupted: !!l.isDisrupted,
    disruptions: (l.disruptions || []).map((d) => d.description).filter(Boolean),
    plannedWorks: (l.plannedWorks || []).map((p) => p.description).filter(Boolean),
    // TfL reports interchange time as a field on the leg *before* the change ("AFTER"), and the
    // time from a station entrance to the platform on access walking legs ("IDEST").
    interchangeMin: l.interChangePosition === 'AFTER' ? Number(l.interChangeDuration) || 0 : 0,
    stationAccessMin: l.interChangePosition === 'IDEST' ? Number(l.interChangeDuration) || 0 : 0,
    // Obstacles list stairs/escalators/lifts per leg. Stairs or escalators → not step-free.
    // Otherwise unknown: TfL does not assert step-free access per leg.
    stepFree: (l.obstacles || []).some((o) => o.type === 'STAIRS' || o.type === 'ESCALATOR') ? false : null,
    obstacles: (l.obstacles || []).map((o) => o.type),
  };
}

/**
 * @returns normalised journey, or null when it does not contain any rail leg.
 * `viable` is false when a connection cannot be made after interchange walking.
 */
export function normaliseJourney(raw, { allowBus = false } = {}) {
  const legs = (raw.legs || []).map(normLeg);
  const transit = legs.filter((l) => !l.isWalk);
  const firstTransitIdx = legs.findIndex((l) => !l.isWalk);
  if (firstTransitIdx < 0) return null;
  const hasRail = transit.some((l) => l.isRail);
  const hasBus = transit.some((l) => l.isBus);
  if (!allowBus && (hasBus || !hasRail)) return null;

  const access = legs.slice(0, firstTransitIdx);
  const accessWalkMin = access.reduce((a, l) => a + l.durationMin, 0);
  const accessWalkM = access.reduce((a, l) => a + l.distanceM, 0);
  const stationAccessMin = access.reduce((a, l) => a + l.stationAccessMin, 0); // already inside accessWalkMin
  const first = legs[firstTransitIdx];

  // Connection margins: next departure − previous arrival − interchange walking.
  const connections = [];
  let prevIdx = firstTransitIdx;
  for (let i = firstTransitIdx + 1; i < legs.length; i++) {
    if (legs[i].isWalk) continue;
    const walkMin = legs.slice(prevIdx + 1, i).reduce((a, l) => a + l.durationMin, 0) + legs[prevIdx].interchangeMin;
    const marginMin = (legs[i].dep - legs[prevIdx].arr) / MIN - walkMin;
    connections.push({ at: legs[i].from.name, fromLine: legs[prevIdx].lineName, toLine: legs[i].lineName, walkMin, marginMin, waitMin: (legs[i].dep - legs[prevIdx].arr) / MIN });
    prevIdx = i;
  }
  const minMarginMin = connections.length ? Math.min(...connections.map((c) => c.marginMin)) : Infinity;
  const viable = legs.every((l) => Number.isFinite(l.dep) && Number.isFinite(l.arr)) &&
    connections.every((c) => c.marginMin >= CONFIG.minConnectionMin - 1e-9);

  const warnings = [];
  for (const l of transit) {
    for (const d of l.disruptions) warnings.push({ kind: 'disruption', line: l.lineName, text: d });
    for (const p of l.plannedWorks) warnings.push({ kind: 'works', line: l.lineName, text: p });
    if (l.delayMin > 0) warnings.push({ kind: 'delay', line: l.lineName, text: `${l.lineName} running about ${l.delayMin} min late.` });
  }
  for (const c of connections) {
    if (c.walkMin >= 6) warnings.push({ kind: 'interchange', text: `Long interchange at ${c.at}: about ${Math.round(c.walkMin)} min walking.` });
    if (c.waitMin >= 20) warnings.push({ kind: 'wait', text: `Long wait at ${c.at}: about ${Math.round(c.waitMin)} min for the ${c.toLine} service.` });
    if (c.marginMin < 2) warnings.push({ kind: 'tight', text: `Tight connection at ${c.at} (${Math.max(0, Math.round(c.marginMin))} min spare).` });
  }

  const key = transit.map((l) => `${l.lineId || l.mode}@${l.dep}`).join('|');
  return {
    key,
    legs,
    start: parseTfl(raw.startDateTime),
    arrival: parseTfl(raw.arrivalDateTime),
    durationMin: raw.duration,
    firstDep: first.dep,
    firstLeg: first,
    departureStation: first.from,
    accessWalkMin,
    accessWalkM,
    stationAccessMin,
    accessSteps: access.flatMap((l) => l.steps),
    changes: Math.max(0, transit.length - 1),
    connections,
    minMarginMin,
    viable,
    modes: [...new Set(transit.map((l) => l.mode))],
    lines: [...new Set(transit.map((l) => l.lineId).filter(Boolean))],
    hasBus, hasNightBus: transit.some((l) => l.isNightBus),
    warnings,
    stepFreeKnown: false, // TfL gives no positive step-free assertion per leg
    hasStairs: legs.some((l) => l.stepFree === false),
    live: { firstConfirmed: false, checkedAt: 0 },
  };
}

/** Replace a journey's access walk with a separately routed one (used for alternative stations). */
export function withAccessWalk(j, walk) {
  if (!walk) return j;
  // Keep any walking TfL already added inside the station (hub → platform) and add the street walk.
  return {
    ...j,
    accessWalkMin: walk.durationMin + j.accessWalkMin,
    accessWalkM: walk.distanceM + j.accessWalkM,
    accessSteps: walk.steps,
    accessEntrance: walk.entrance,
    accessWalkApprox: !!walk.approximate,
  };
}
