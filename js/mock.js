// ⚠ MOCK DATA — FOR DEVELOPMENT AND TESTS ONLY. NOT REAL TfL SERVICES.
// A tiny synthetic network shaped exactly like TfL Unified API responses, so the engine and UI
// can be exercised without network access. Enabled in the app only with ?mock=1, behind a banner.
import { serviceNight, serviceMinuteToEpoch, toTflLocal } from './time.js';

const MIN = 60_000;
export function makeMockNetwork(cfg = {}) {
  const n = {
    walkFromVenue: 7, walkToAlt: 12, interchangeWalk: 4,
    lineA: { id: 'piccadilly', name: 'Piccadilly', first: 5 * 60 + 32, last: 24 * 60 + 12, every: 10, ride: 9, from: 'Covent Garden Underground Station', fromId: '940GZZLUCGN' },
    lineAalt: { id: 'piccadilly', name: 'Piccadilly', first: 5 * 60 + 39, last: 24 * 60 + 9, every: 10, ride: 7, from: 'Holborn Underground Station', fromId: '940GZZLUHBN' },
    lineB: { id: 'metropolitan', name: 'Metropolitan', first: 5 * 60 + 35, last: 24 * 60 + 20, every: 15, ride: 28, from: "King's Cross St. Pancras Underground Station", fromId: '940GZZLUKSX' },
    nightService: false, // true = continuous Night Tube style service
    nightExtra: 0,       // with nightService: extra minutes on the line B ride once its day timetable ends
    delayMin: 0,
    ...cfg,
  };
  return n;
}

function nextDep(line, minute, night) {
  if (night) return Math.ceil(minute / line.every) * line.every;
  const k = Math.max(0, Math.ceil((minute - line.first) / line.every));
  const dep = line.first + k * line.every;
  return dep <= line.last ? dep : null;
}

function leg(mode, depE, arrE, from, to, extra = {}) {
  return {
    mode: { id: mode, name: mode }, duration: Math.round((arrE - depE) / MIN),
    departureTime: toTflLocal(depE), arrivalTime: toTflLocal(arrE), scheduledDepartureTime: toTflLocal(depE - (extra.delayMin || 0) * MIN),
    departurePoint: { commonName: from.name, naptanId: from.id || '', platformName: from.platform || '' },
    arrivalPoint: { commonName: to.name, naptanId: to.id || '' },
    instruction: { summary: extra.summary || '', steps: extra.steps || [] },
    routeOptions: extra.line ? [{ name: extra.line.name, lineIdentifier: { id: extra.line.id }, directions: [extra.direction || ''] }] : [{ name: '' }],
    distance: extra.distance || 0, isDisrupted: false,
    ...(extra.access ? { interChangeDuration: String(extra.access), interChangePosition: 'IDEST' } : {}), disruptions: extra.disruptions || [], plannedWorks: [],
  };
}

export function mockApi(net = makeMockNetwork()) {
  const dest = { name: 'Harrow-on-the-Hill Underground Station', id: '940GZZLUHOH' };
  function build(fromAlt, T, max = 3) {
    const sn = serviceNight(T); const sd = sn.serviceDate;
    const base = serviceMinuteToEpoch(sd, 0);
    const out = [];
    let t = Math.ceil((T - base) / MIN);
    const lineA = fromAlt ? net.lineAalt : net.lineA;
    const walk = fromAlt ? 0 : net.walkFromVenue;
    for (let i = 0; i < max; i++) {
      const aDep = nextDep(lineA, t + walk, net.nightService);
      let day = sd; let a = aDep; let tb;
      if (a == null) { // next morning
        day = sn.serviceDate; a = 24 * 60 + lineA.first;
      }
      const aArr = a + lineA.ride;
      let b = nextDep(net.lineB, aArr + net.interchangeWalk + 1, net.nightService);
      if (b == null) b = 24 * 60 + net.lineB.first;
      tb = b;
      // nightExtra: after the day timetable ends, the all-night service takes longer (a slower route).
      const ride = net.lineB.ride + (net.nightService && net.nightExtra && b > net.lineB.last ? net.nightExtra : 0);
      const E = (m) => serviceMinuteToEpoch(day, m);
      const legs = [];
      if (walk) legs.push(leg('walking', E(a - walk), E(a), { name: 'Your location' }, { name: lineA.from, id: lineA.fromId }, { distance: 620, access: 3, summary: `Walk to ${lineA.from}`, steps: [{ descriptionHeading: 'Continue along', description: 'Long Acre for 420 metres' }, { descriptionHeading: 'Turn left on to', description: 'James Street' }] }));
      legs.push(leg('tube', E(a) + net.delayMin * MIN, E(aArr) + net.delayMin * MIN, { name: lineA.from, id: lineA.fromId, platform: 'Westbound - Platform 1' }, { name: net.lineB.from, id: net.lineB.fromId }, { line: lineA, direction: 'Heathrow via King\'s Cross', delayMin: net.delayMin }));
      Object.assign(legs.at(-1), { interChangeDuration: String(net.interchangeWalk), interChangePosition: 'AFTER' }); // as TfL does
      legs.push(leg('tube', E(tb), E(tb + ride), { name: net.lineB.from, id: net.lineB.fromId, platform: 'Platform 1' }, dest, { line: net.lineB, direction: 'Amersham' }));
      out.push({ startDateTime: legs[0].departureTime, arrivalDateTime: legs.at(-1).arrivalTime, duration: Math.round((E(tb + ride) - E(a - walk)) / MIN), legs });
      t = a - walk + 1;
      if (a > 24 * 60 + 4 * 60) break;
    }
    return { journeys: out, lines: [] };
  }
  return {
    calls: 0,
    async journeys(from, to, T, opts = {}) {
      this.calls++;
      if (opts.modes?.length === 1 && opts.modes[0] === 'walking') {
        return { journeys: [{ startDateTime: toTflLocal(T), arrivalDateTime: toTflLocal(T + net.walkToAlt * MIN), duration: net.walkToAlt, legs: [leg('walking', T, T + net.walkToAlt * MIN, { name: 'Your location' }, { name: 'Holborn Underground Station' }, { distance: 980, steps: [{ descriptionHeading: 'Continue along', description: 'Kingsway' }] })] }] };
      }
      if (opts.modes?.includes('bus')) {
        const legs = [leg('walking', T, T + 5 * MIN, { name: 'Your location' }, { name: 'Trafalgar Square / Charing Cross Stn' }, { distance: 400 }),
          leg('bus', T + 9 * MIN, T + 64 * MIN, { name: 'Trafalgar Square / Charing Cross Stn' }, { name: 'Harrow Bus Station' }, { line: { id: 'n18', name: 'N18' }, direction: 'Harrow Weald' })];
        return { journeys: [{ startDateTime: legs[0].departureTime, arrivalDateTime: legs[1].arrivalTime, duration: 64, legs }] };
      }
      return build(from === '940GZZLUHBN' || from === 'HUBHBN', T);
    },
    async walkRoute(fromLatLon, toId, T) {
      return { durationMin: net.walkToAlt, distanceM: 980, steps: ['Continue along Kingsway'], entrance: 'Holborn Station, Kingsway entrance' };
    },
    async nearbyStations() {
      return [{ id: '940GZZLUCGN', icsId: '1000056', name: 'Covent Garden Underground Station', straightLineM: 450, modes: ['tube'] },
        { id: '940GZZLUHBN', icsId: '940GZZLUHBN', name: 'Holborn Underground Station', straightLineM: 760, modes: ['tube'] }];
    },
    async lineStatus(ids) { return ids.map((id) => ({ id, name: id[0].toUpperCase() + id.slice(1), lineStatuses: [{ statusSeverity: 10, statusSeverityDescription: 'Good Service' }] })); },
    async arrivals() { return []; },
    async searchStations(q) {
      return [{ id: 'HUBHOH', icsId: '1000101', name: 'Harrow-on-the-Hill', modes: ['tube', 'national-rail'], zone: '5' }].filter((s) => s.name.toLowerCase().includes(q.toLowerCase()));
    },
    async findPlaces(q) { return [
      { name: `${q} Bus Station (mock)`, lat: 51.5129, lon: -0.1243, kind: 'bus', modes: [], type: 'Bus stop', area: 'Mock' },
      { name: `${q} Station (mock)`, lat: 51.5129, lon: -0.1243, kind: 'rail', modes: ['tube'], type: 'Station or stop', area: 'Mock' },
      { name: `${q} (mock)`, lat: 51.5129, lon: -0.1243, kind: 'place', modes: [], type: 'Place' },
    ].sort((a, b) => (b.kind === 'rail') - (a.kind === 'rail')); },
  };
}
