// LIVE check against api.tfl.gov.uk (not part of `npm test`). Usage:
//   NODE_USE_ENV_PROXY=1 node tests/live/live-check.mjs "51.5129,-0.1243" 1000102 [HH:MM]
import { planLastJourney } from '../../js/planner.js';
import { fmtTime, londonParts, londonToEpoch } from '../../js/time.js';
import * as tfl from '../../js/tfl.js';
const [ll = '51.5129,-0.1243', dest = '1000102', at, date] = process.argv.slice(2);
const [lat, lon] = ll.split(',').map(Number);
let now = Date.now();
if (at) { const p = date ? (([y, m, d]) => ({ y, m, d }))(date.split('-').map(Number)) : londonParts(now); const [h, m] = at.split(':').map(Number); now = londonToEpoch(p.y, p.m, p.d, h, m); }
const prefs = { bufferMin: 10, pace: 'normal', maxWalkM: 1600, maxChanges: 3, stepFree: false, eventMode: false, eventAllowanceMin: 15 };
const t0 = Date.now();
const r = await planLastJourney({ origin: { lat, lon }, dest: { icsId: dest }, prefs, now, api: tfl });
console.log(`kind=${r.kind} calls=${r.calls} ${((Date.now() - t0) / 1000).toFixed(1)}s serviceNight=${r.serviceNight.serviceDate}`);
for (const l of r.log) console.log('  probe', l.from, l.at, '→', l.found, l.latest || '');
const show = (j) => `${fmtTime(j.deadline.leave)} leave | ${j.departureStation.name} ${fmtTime(j.firstDep)} | ${j.legs.filter((x) => !x.isWalk).map((x) => `${x.lineName} ${fmtTime(x.dep)}`).join(' → ')} | arr ${fmtTime(j.arrival)} | walk ${j.accessWalkMin}m/${Math.round(j.accessWalkM)}m (station ${j.stationAccessMin}) | margin ${j.minMarginMin}`;
if (r.kind === 'last') { console.log('PRIMARY', show(r.primary)); for (const a of r.alternatives) console.log(' ALT', a.label, show(a.j), a.note || ''); for (const c of r.candidates.slice(0, 6)) console.log('  cand', show(c)); console.log(r.notes); console.log('warnings', r.primary.warnings); }
if (r.kind === 'overnight') for (const j of r.next) console.log(' NEXT', show(j));
