// Engine tests. All transport data here is MOCK (synthetic, TfL-shaped) — not real services.
import test from 'node:test';
import assert from 'node:assert/strict';
import { londonToEpoch, parseTfl, serviceNight, fmtTime, londonOffset, toTflLocal, fmtCountdown, fmtLeft } from '../js/time.js';
import { normaliseJourney } from '../js/journey-model.js';
import { deadlineFor, statusAt } from '../js/deadline.js';
import { walkLimits, planLastJourney, planAtTime, planNightOptions, compareJourneys, pickAlternatives } from '../js/planner.js';
import { mockApi, makeMockNetwork } from '../js/mock.js';
import { explainChange } from '../js/monitor.js';

const MIN = 60_000;
const prefs = { bufferMin: 10, pace: 'normal', maxWalkMin: 20, maxChanges: 3, stepFree: false, eventMode: false, eventAllowanceMin: 15 };
const origin = { lat: 51.5129, lon: -0.1243 };
const dest = { icsId: '1000101', name: 'Harrow-on-the-Hill' };
const at = (y, m, d, h, mi) => londonToEpoch(y, m, d, h, mi);

// ---------- time ----------
test('GMT and BST offsets', () => {
  assert.equal(londonOffset(Date.UTC(2026, 11, 21, 12)), 0);
  assert.equal(londonOffset(Date.UTC(2026, 6, 1, 12)), 3_600_000);
});
test('TfL local strings parse in Europe/London regardless of device zone', () => {
  assert.equal(parseTfl('2026-07-01T23:42:00'), Date.UTC(2026, 6, 1, 22, 42));
  assert.equal(parseTfl('2026-12-21T23:42:00'), Date.UTC(2026, 11, 21, 23, 42));
  assert.equal(toTflLocal(parseTfl('2026-07-01T00:05:00')), '2026-07-01T00:05:00');
});
test('DST change nights (clocks back 25 Oct 2026, forward 29 Mar 2026)', () => {
  // 01:30 happens twice on 25 Oct; we resolve to the first (BST) occurrence and arithmetic stays in instants.
  const a = at(2026, 10, 25, 0, 30); const b = at(2026, 10, 25, 3, 0);
  assert.equal((b - a) / MIN, 210); // 3.5 h of real time, not 2.5
  const c = at(2026, 3, 29, 0, 30); const d = at(2026, 3, 29, 3, 0);
  assert.equal((d - c) / MIN, 90);
});
test('service night: 00:30 Saturday belongs to Friday night', () => {
  const sn = serviceNight(at(2026, 12, 19, 0, 30)); // Sat 19 Dec 00:30
  assert.equal(sn.serviceDate, '2026-12-18');
  assert.equal(sn.weekday, 5);
  assert.equal(sn.isFriOrSatNight, true);
  assert.equal(fmtTime(sn.end), '04:30');
  assert.equal(serviceNight(at(2026, 12, 18, 23, 59)).serviceDate, '2026-12-18');
});
test('bank holiday context', () => {
  assert.equal(serviceNight(at(2026, 12, 25, 22, 0)).bankHoliday, 'Christmas Day');
  assert.equal(serviceNight(at(2026, 12, 27, 22, 0)).nextIsBankHoliday, 'Boxing Day (substitute)');
});
test('display countdown: minutes, hours, seconds only at the end, rounded down', () => {
  assert.equal(fmtLeft(23 * MIN + 59_000).text, '23 min');
  assert.equal(fmtLeft(100 * MIN).num, '1 h 40');
  assert.equal(fmtLeft(65 * MIN).num, '1 h 05');
  assert.equal(fmtLeft(102_000).num, '1:42');
  assert.equal(fmtLeft(120_000).num, '2');
  assert.equal(fmtLeft(-5).text, '0 min');
});
test('countdown formatting', () => { assert.equal(fmtCountdown(84 * MIN), '01:24:00'); assert.equal(fmtCountdown(-61_000), '−00:01:01'); });

// ---------- journey model ----------
function rawJourney(legs) { return { startDateTime: legs[0].departureTime, arrivalDateTime: legs.at(-1).arrivalTime, duration: 0, legs }; }
function L(mode, dep, arr, extra = {}) {
  return { mode: { id: mode }, departureTime: dep, arrivalTime: arr, duration: Math.round((parseTfl(arr) - parseTfl(dep)) / MIN),
    departurePoint: { commonName: extra.from || 'A' }, arrivalPoint: { commonName: extra.to || 'B' },
    routeOptions: [{ name: extra.line || '', lineIdentifier: extra.line ? { id: extra.line.toLowerCase() } : undefined }], distance: extra.distance || 0 };
}
test('rejects a connection that cannot be made after interchange walking', () => {
  const j = normaliseJourney(rawJourney([
    L('tube', '2026-12-21T23:50:00', '2026-12-22T00:05:00', { line: 'Central' }),
    L('walking', '2026-12-22T00:05:00', '2026-12-22T00:10:00'),
    L('overground', '2026-12-22T00:09:00', '2026-12-22T00:30:00', { line: 'Weaver' }),
  ]));
  assert.equal(j.viable, false);
  assert.ok(j.minMarginMin < 0);
});
test('accepts a valid connection across midnight and counts changes', () => {
  const j = normaliseJourney(rawJourney([
    L('walking', '2026-12-21T23:40:00', '2026-12-21T23:48:00', { distance: 600 }),
    L('tube', '2026-12-21T23:50:00', '2026-12-22T00:05:00', { line: 'Central' }),
    L('walking', '2026-12-22T00:05:00', '2026-12-22T00:08:00'),
    L('elizabeth-line', '2026-12-22T00:14:00', '2026-12-22T00:40:00', { line: 'Elizabeth' }),
  ]));
  assert.equal(j.viable, true); assert.equal(j.changes, 1); assert.equal(j.accessWalkMin, 8); assert.equal(j.minMarginMin, 6);
  assert.ok(j.arrival > j.firstDep);
});
test('bus-only or bus-mixed journeys are excluded from the primary rail calculation', () => {
  const raw = rawJourney([L('bus', '2026-12-22T00:10:00', '2026-12-22T01:00:00', { line: 'N18' })]);
  assert.equal(normaliseJourney(raw), null);
  assert.equal(normaliseJourney(raw, { allowBus: true }).hasNightBus, true);
});

// ---------- deadline ----------
test('leave = first train − walk − buffer − event allowance (brief example: 12 + 15 + 10 = 37)', () => {
  const j = { firstDep: at(2026, 12, 21, 23, 42), accessWalkMin: 12 };
  const d = deadlineFor(j, { ...prefs, eventMode: true, eventAllowanceMin: 15 });
  assert.equal(d.parts.total, 37); assert.equal(fmtTime(d.leave), '23:05'); assert.equal(fmtTime(d.latestPhysical), '23:30');
});
test('status thresholds and passed-deadline handling', () => {
  const d = { leave: 100 * MIN, latestPhysical: 110 * MIN };
  assert.equal(statusAt(0, d).id, 'plenty');
  assert.equal(statusAt(75 * MIN, d).id, 'approach');
  assert.equal(statusAt(90 * MIN, d).id, 'prepare');
  assert.equal(statusAt(97 * MIN, d).id, 'soon');
  assert.equal(statusAt(100 * MIN + 10_000, d).id, 'now');
  const r = statusAt(104 * MIN, d); assert.equal(r.id, 'atRisk'); assert.equal(r.physicalMarginMs, 6 * MIN);
  assert.equal(statusAt(111 * MIN, d).id, 'gone');
});

test('walking limit is set in minutes; search radius follows pace', () => {
  assert.deepEqual(walkLimits({ maxWalkMin: 10, pace: 'normal' }), { maxWalkMin: 10, searchM: 800 });
  assert.deepEqual(walkLimits({ maxWalkMin: 10, pace: 'relaxed' }), { maxWalkMin: 10, searchM: 650 });
  assert.equal(walkLimits({ maxWalkM: 1600, pace: 'normal' }).maxWalkMin, 20); // older saved setting
});

// ---------- chosen leave time (MOCK network) ----------
test('leave at a set time: countdown to that time, buffer-safe train that arrives first', async () => {
  const api = mockApi(makeMockNetwork());
  const leaveAt = at(2026, 12, 21, 22, 30);
  const r = await planAtTime({ origin, dest, prefs, at: leaveAt, now: at(2026, 12, 21, 21, 0), api });
  assert.equal(r.kind, 'at');
  assert.equal(r.primary.deadline.leave, leaveAt);
  assert.ok(r.primary.deadline.latestLeave >= leaveAt, 'train must be catchable when leaving at the chosen time');
  for (const j of r.candidates) assert.ok(j.firstDep - (j.accessWalkMin + prefs.bufferMin) * MIN >= leaveAt - MIN, 'buffer kept for every option');
  for (let i = 1; i < r.candidates.length; i++) assert.ok(r.candidates[i].arrival >= r.candidates[0].arrival - 3 * MIN);
  // Past the chosen time but before the buffer-safe latest leave: "Leave now", not "at risk".
  const d = r.primary.deadline;
  if (d.latestLeave - d.leave > 2 * MIN) assert.equal(statusAt(d.leave + 90_000, d).id, 'now');
});
test('leave at a set time after the last train: tooLate', async () => {
  const api = mockApi(makeMockNetwork());
  const r = await planAtTime({ origin, dest, prefs, at: at(2026, 12, 22, 1, 30), now: at(2026, 12, 21, 21, 0), api });
  assert.equal(r.kind, 'tooLate');
});

// ---------- planner (MOCK network) ----------
test('finds the last viable journey, not the last first-leg train', async () => {
  // Last Piccadilly from Covent Garden 00:12 reaches KX 00:21 — after the last Metropolitan (00:20).
  // The last *complete* journey is the 00:02 (arr 00:11, +4 walk → Metropolitan 00:20).
  const api = mockApi(makeMockNetwork());
  const r = await planLastJourney({ origin, dest, prefs, now: at(2026, 12, 21, 21, 0), api });
  assert.equal(r.kind, 'last');
  assert.equal(fmtTime(r.primary.firstDep), '00:02');
  assert.equal(fmtTime(r.primary.legs.at(-1).dep), '00:20');
  assert.equal(fmtTime(r.primary.deadline.leave), '23:45'); // 00:02 − 7 walk − 10 buffer
  assert.ok(r.calls <= 20, `used ${r.calls} planner calls`);
});
test('a more distant station with a later journey wins', async () => {
  // Holborn: 12 min walk, Piccadilly 00:09 → KX 00:16 + 4 = 00:20 → margin 0 → not viable.
  // Shorter interchange so Holborn's 00:09 connects (leave 23:47), and Covent Garden's last useful
  // train is 23:52 (leave 23:35). The further station buys 12 more minutes.
  const net = makeMockNetwork({ interchangeWalk: 3 }); net.lineA.last = 23 * 60 + 52;
  const api = mockApi(net);
  const r = await planLastJourney({ origin, dest, prefs, now: at(2026, 12, 21, 21, 0), api });
  assert.equal(r.primary.departureStation.name, 'Holborn Underground Station');
  assert.equal(fmtTime(r.primary.deadline.leave), '23:47');
  assert.ok(r.alternatives.length >= 1);
});
test('similar deadlines (within 3 min) prefer the shorter walk', async () => {
  const api = mockApi(makeMockNetwork({ interchangeWalk: 3 })); // CG 23:45 vs Holborn 23:47
  const r = await planLastJourney({ origin, dest, prefs, now: at(2026, 12, 21, 21, 0), api });
  assert.equal(r.primary.departureStation.name, 'Covent Garden Underground Station');
});
test('larger safety buffer moves the deadline earlier and is never reduced', async () => {
  const api = mockApi(makeMockNetwork());
  const r = await planLastJourney({ origin, dest, prefs: { ...prefs, bufferMin: 20 }, now: at(2026, 12, 21, 21, 0), api });
  assert.equal(fmtTime(r.primary.deadline.leave), '23:35');
  assert.equal(r.primary.deadline.parts.buffer, 20);
});
test('after the last train: missed result with night bus options', async () => {
  const api = mockApi(makeMockNetwork());
  const now = at(2026, 12, 22, 0, 30);
  const r = await planLastJourney({ origin, dest, prefs, now, api });
  assert.equal(r.kind, 'missed');
  const night = await planNightOptions({ origin, dest, prefs, now, api });
  assert.equal(night[0].hasNightBus, true);
});
test('overnight on a slower route → warns when the quicker route ends', async () => {
  const api = mockApi(makeMockNetwork({ nightService: true, nightExtra: 20 }));
  const r = await planLastJourney({ origin, dest, prefs, now: at(2026, 12, 18, 23, 0), api });
  assert.equal(r.kind, 'overnight');
  assert.ok(r.fast, 'expected a quicker-route warning');
  const lastB = r.fast.journey.legs.filter((l) => !l.isWalk).at(-1);
  // Day timetable for line B ends at 00:20; the quick journey must use a departure at or before it.
  assert.ok(lastB.dep <= at(2026, 12, 19, 0, 20), fmtTime(lastB.dep));
  assert.ok(lastB.dep >= at(2026, 12, 19, 0, 5), `too early: ${fmtTime(lastB.dep)}`);
  assert.ok(r.fast.extraMin >= 15 && r.fast.extraMin <= 25, String(r.fast.extraMin));
  assert.ok(r.fast.journey.deadline.leave > at(2026, 12, 18, 23, 0));
});

test('overnight on the same route → no quicker-route warning', async () => {
  const api = mockApi(makeMockNetwork({ nightService: true }));
  const r = await planLastJourney({ origin, dest, prefs, now: at(2026, 12, 18, 23, 0), api });
  assert.equal(r.kind, 'overnight');
  assert.equal(r.fast, null);
});

test('continuous overnight service → no last-train countdown', async () => {
  const api = mockApi(makeMockNetwork({ nightService: true }));
  const r = await planLastJourney({ origin, dest, prefs, now: at(2026, 12, 19, 0, 30), api });
  assert.equal(r.kind, 'overnight');
  assert.ok(r.next.length > 0);
});
test('deadline passed but still physically possible stays visible as at-risk', async () => {
  const api = mockApi(makeMockNetwork());
  const now = at(2026, 12, 21, 23, 50); // deadline 23:45 passed; latest physical 23:55
  const r = await planLastJourney({ origin, dest, prefs, now, api });
  assert.equal(r.kind, 'last');
  assert.equal(statusAt(now, r.primary.deadline).id, 'atRisk');
});
test('closed line removes journeys that use it', async () => {
  const api = mockApi(makeMockNetwork());
  api.lineStatus = async (ids) => ids.map((id) => ({ id, name: id, lineStatuses: [{ statusSeverity: id === 'metropolitan' ? 2 : 10, reason: 'Metropolitan line suspended' }] }));
  const r = await planLastJourney({ origin, dest, prefs, now: at(2026, 12, 21, 21, 0), api });
  assert.equal(r.kind, 'missed');
});
test('line status failure degrades to timetable-only with a note', async () => {
  const api = mockApi(makeMockNetwork());
  api.lineStatus = async () => { throw new Error('down'); };
  const r = await planLastJourney({ origin, dest, prefs, now: at(2026, 12, 21, 21, 0), api });
  assert.equal(r.kind, 'last');
  assert.ok(r.notes.some((n) => /timetable data only/.test(n)));
});
test('walking route failure falls back to a labelled approximation', async () => {
  const api = mockApi(makeMockNetwork({ interchangeWalk: 3 }));
  api.walkRoute = async () => { throw new Error('no route'); };
  const r = await planLastJourney({ origin, dest, prefs, now: at(2026, 12, 21, 21, 0), api });
  assert.ok(r.notes.some((n) => /approximate/.test(n)));
  const hol = r.candidates.find((c) => c.departureStation.name.startsWith('Holborn'));
  assert.equal(hol.accessWalkApprox, true);
});
test('API failure surfaces as an error (no invented journey)', async () => {
  const api = mockApi(); api.journeys = async () => { throw new Error('TfL down'); };
  await assert.rejects(planLastJourney({ origin, dest, prefs, now: at(2026, 12, 21, 21, 0), api }));
});
test('change explanation', () => {
  const mk = (key, leave, line) => ({ key, deadline: { leave }, firstLeg: { lineName: line }, legs: [{ isWalk: false, lineName: line }] });
  const msg = explainChange(mk('a', at(2026, 12, 21, 23, 24), 'Metropolitan'), mk('b', at(2026, 12, 21, 23, 12), 'Jubilee'), null, []);
  assert.equal(msg, 'Your original Metropolitan connection is no longer available. Your new recommended departure time is 23:12, which is 12 minutes earlier.');
});
test('tie-break prefers fewer changes when deadlines are within 3 minutes', () => {
  const a = { deadline: { leave: 1000 * MIN }, changes: 2, accessWalkM: 500, minMarginMin: 5, arrival: 0, firstDep: 0, accessWalkMin: 0 };
  const b = { deadline: { leave: 998 * MIN }, changes: 0, accessWalkM: 500, minMarginMin: Infinity, arrival: 0, firstDep: 0, accessWalkMin: 0 };
  assert.ok(compareJourneys(a, b) > 0);
});

test('TfL interChangeDuration on the leg before a change is counted (real response shape)', () => {
  // Shape observed from api.tfl.gov.uk on 2026-12-21: Piccadilly → Jubilee at Green Park, 4 min interchange.
  const a = { ...L('tube', '2026-12-21T23:37:00', '2026-12-21T23:41:00', { line: 'Piccadilly' }), interChangeDuration: '4', interChangePosition: 'AFTER' };
  const b = L('tube', '2026-12-21T23:45:00', '2026-12-21T23:55:00', { line: 'Jubilee' });
  const ok = normaliseJourney(rawJourney([a, b]));
  // TfL planned this itself: its interchange time is the minimum, so 0 spare is viable but tight.
  assert.equal(ok.connections[0].walkMin, 4); assert.equal(ok.minMarginMin, 0); assert.equal(ok.viable, true);
  assert.ok(ok.warnings.some((w) => w.kind === 'tight'));
  const impossible = normaliseJourney(rawJourney([{ ...a, interChangeDuration: '5' }, b]));
  assert.equal(impossible.viable, false);
});
test('access walk includes TfL station access time (IDEST) without double counting', () => {
  const w = { ...L('walking', '2026-12-21T23:30:00', '2026-12-21T23:37:00', { distance: 68 }), interChangeDuration: '5', interChangePosition: 'IDEST' };
  const j = normaliseJourney(rawJourney([w, L('tube', '2026-12-21T23:37:00', '2026-12-21T23:41:00', { line: 'Piccadilly' })]));
  assert.equal(j.accessWalkMin, 7); assert.equal(j.stationAccessMin, 5);
  assert.equal(fmtTime(deadlineFor(j, prefs).leave), '23:20'); // 23:37 − 7 − 10, access not added twice
});

// ---------- v1.1: leaving-now and first train ----------
import { relevantArrivals } from '../js/go.js';
import { planFirstTrain } from '../js/planner.js';
test('live departures keep the planned train\'s platform only', () => {
  const dep = Date.UTC(2026, 11, 21, 23, 0);
  const j = { firstLeg: { lineId: 'bakerloo', dep, direction: "Queen's Park Underground Station" } };
  const iso = (m) => new Date(dep + m * MIN).toISOString();
  const preds = [
    { lineId: 'bakerloo', platformName: 'Northbound - Platform 1', destinationName: 'Stonebridge Park Underground Station', expectedArrival: iso(1), vehicleId: 'a' },
    { lineId: 'bakerloo', platformName: 'Southbound - Platform 2', destinationName: 'Elephant & Castle Underground Station', expectedArrival: iso(-2), vehicleId: 'b' },
    { lineId: 'northern', platformName: 'Northbound - Platform 5', destinationName: 'High Barnet', expectedArrival: iso(0), vehicleId: 'c' },
    { lineId: 'bakerloo', platformName: 'Northbound - Platform 1', destinationName: "Queen's Park Underground Station", expectedArrival: iso(9), vehicleId: 'd' },
  ];
  const r = relevantArrivals(j, preds, dep - 10 * MIN);
  assert.equal(r.platform, 'Northbound - Platform 1');
  assert.deepEqual(r.trains.map((t) => t.vehicleId), ['a', 'd']);
  assert.equal(r.matchedPlanned.vehicleId, 'a');
});
test('first train tomorrow after the last train has gone (MOCK)', async () => {
  const api = mockApi(makeMockNetwork());
  const j = await planFirstTrain({ origin, dest, prefs, now: at(2026, 12, 22, 0, 40), api });
  assert.equal(fmtTime(j.firstDep), '05:32');
});
