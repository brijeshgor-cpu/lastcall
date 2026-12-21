// Departure deadline calculator and status classification.
//
// leave = first train departure − access walk − station access − safety buffer − event allowance
//
// Station access: TfL's walking legs already route to the station entrance and its planner
// includes platform access in leg timings, so stationAccessMin defaults to 0 to avoid
// double counting. Interchange walking is checked separately in journey-model.js.
const MIN = 60_000;

export function deadlineFor(j, prefs, stationAccessMin = 0) {
  const buffer = prefs.bufferMin;
  const event = prefs.eventMode ? prefs.eventAllowanceMin : 0;
  const walk = j.accessWalkMin;
  const leave = j.firstDep - (walk + stationAccessMin + buffer + event) * MIN;
  const latestPhysical = j.firstDep - (walk + stationAccessMin) * MIN; // no buffer, no event allowance
  return { leave, latestPhysical, parts: { walk, stationAccessMin, buffer, event, total: walk + stationAccessMin + buffer + event } };
}

export const STATUS = {
  plenty:   { id: 'plenty', tone: 'ok', msg: 'Enjoy your evening.' },
  approach: { id: 'approach', tone: 'ok', msg: 'Keep an eye on the time.' },
  prepare:  { id: 'prepare', tone: 'warn', msg: 'Time to start wrapping up.' },
  soon:     { id: 'soon', tone: 'warn', msg: 'Get ready to leave.' },
  now:      { id: 'now', tone: 'alert', msg: 'Leave now.' },
  atRisk:   { id: 'atRisk', tone: 'alert', msg: 'Your planned safety buffer is now at risk.' },
  gone:     { id: 'gone', tone: 'alert', msg: 'This journey is no longer available.' },
};

/** Classify from absolute timestamps (never from a decremented counter). */
export function statusAt(now, d) {
  const left = d.leave - now;
  if (left > 30 * MIN) return { ...STATUS.plenty, left };
  if (left > 15 * MIN) return { ...STATUS.approach, left };
  if (left > 5 * MIN) return { ...STATUS.prepare, left };
  if (left > 0) return { ...STATUS.soon, left };
  if (left > -MIN) return { ...STATUS.now, left };
  // Chosen-time plans: past your chosen time, the train still works with the buffer intact until latestLeave.
  if (d.latestLeave && now < d.latestLeave) return { ...STATUS.now, left };
  const physical = d.latestPhysical - now;
  if (physical > 0) return { ...STATUS.atRisk, left, physicalMarginMs: physical };
  return { ...STATUS.gone, left };
}
