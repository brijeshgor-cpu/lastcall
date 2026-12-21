// "I'm leaving now" mode: what to do next on the way to the first train.
import { fmtTime, fmtCountdown } from './time.js';
import { esc, cleanName, lineTag, metres } from './ui.js';

const MIN = 60_000;
const fmtSpare = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);

/** Live departures for the journey's first leg: same line, same platform as the planned train where known. */
export function relevantArrivals(j, preds, now) {
  const leg = j.firstLeg;
  const onLine = (preds || []).filter((p) => !leg.lineId || p.lineId === leg.lineId)
    .map((p) => ({ ...p, at: Date.parse(p.expectedArrival) }))
    .filter((p) => p.at >= now - 30_000)
    .sort((a, b) => a.at - b.at);
  // Learn the platform from the planned train (matched by time) or from a train to the same terminus.
  const near = onLine.filter((p) => Math.abs(p.at - leg.dep) <= 3 * MIN)
    .sort((a, b) => Math.abs(a.at - leg.dep) - Math.abs(b.at - leg.dep));
  const byTime = near[0];
  const dir = cleanName(leg.direction).toLowerCase();
  const byDest = dir && onLine.find((p) => cleanName(p.destinationName || '').toLowerCase() === dir);
  const platform = (byTime || byDest)?.platformName;
  const list = platform ? onLine.filter((p) => p.platformName === platform) : onLine;
  return { platform: platform || '', trains: list.slice(0, 4), matchedPlanned: byTime || null };
}

export function goHtml(j, now, live) {
  const leg = j.firstLeg;
  const trainAt = live?.matchedPlanned?.at || leg.dep;
  const toTrain = trainAt - now;
  const reachAt = now + j.accessWalkMin * MIN;
  const spare = Math.round((trainAt - reachAt) / MIN);
  let tone = 'ok'; let advice;
  if (toTrain <= 0) { tone = 'alert'; advice = 'This train has left. Check the next departures below or refresh your journey.'; }
  else if (spare < 0) { tone = 'alert'; advice = `At your walking pace you would reach the platform about ${-spare} min after this train leaves. Hurry, or refresh for the next option.`; }
  else if (spare < 3) { tone = 'warn'; advice = `Tight: about ${spare} min spare at the platform. Keep moving.`; }
  else if (spare > 45) advice = `No rush: walking now gets you there about ${fmtSpare(spare)} early. Your countdown will be more useful nearer the time.`;
  else advice = `Walk now and you'll be on the platform about ${spare} min before it leaves.`;

  const steps = [];
  steps.push({ t: now, text: `Walk to <strong>${esc(cleanName(j.departureStation.name))}</strong>`, sub: `${metres(j.accessWalkM)} · about ${Math.round(j.accessWalkMin)} min${j.stationAccessMin ? ` incl. ${j.stationAccessMin} min inside the station` : ''}`, detail: (j.accessSteps || []) });
  const transit = j.legs.filter((l) => !l.isWalk);
  transit.forEach((l, i) => {
    const plat = i === 0 ? (live?.platform || l.from.platform) : l.from.platform;
    steps.push({ t: l.dep, text: `${i === 0 ? 'Board' : `At ${esc(cleanName(l.from.name))}, change to`} ${lineTag(l)}`, sub: [l.direction && `towards ${esc(cleanName(l.direction))}`, plat && esc(plat), `departs ${fmtTime(l.dep)}`].filter(Boolean).join(' · ') });
    if (i === transit.length - 1) steps.push({ t: j.arrival, text: `Arrive at <strong>${esc(cleanName(l.to.name))}</strong>`, sub: `about ${fmtTime(j.arrival)}` });
  });
  // Current step: the last one whose time has come (walking is current until the first train leaves).
  let current = 0; steps.forEach((s, i) => { if (i > 0 && now >= s.t - 60_000) current = i; });

  const trains = live === null ? '<p class="meta">Checking live departures…</p>'
    : live?.unsupported ? '<p class="meta">Live departures are not available for this service. Times are from the timetable.</p>'
      : live?.error ? `<p class="meta">${esc(live.error)}</p>`
        : live.trains.length ? `<ul class="status-list">${live.trains.map((p) => {
          const mins = Math.max(0, Math.round((p.at - now) / MIN));
          const planned = live.matchedPlanned && p.vehicleId === live.matchedPlanned.vehicleId && p.at === live.matchedPlanned.at;
          return `<li><div class="st-row"><span class="bar" style="--lc:var(--lcl)"></span><span class="nm">${esc(cleanName(p.destinationName || p.towards || ''))}${planned ? ' <span class="badge live">Your train</span>' : ''}</span><span class="tx">${mins === 0 ? 'Due' : `${mins} min`}</span><span></span></div></li>`;
        }).join('')}</ul><p class="meta">${esc(live.platform || 'All platforms')} · live from TfL · updated ${fmtTime(live.at)}</p>`
          : '<p class="meta">No live departures listed for this line right now.</p>';

  return {
    tone,
    count: toTrain > 0 ? fmtCountdown(toTrain) : '00:00:00',
    label: `${leg.lineName}${leg.mode === 'tube' ? ' line' : ''} from ${cleanName(j.departureStation.name)} at ${fmtTime(trainAt)}${live?.matchedPlanned ? ' (live)' : ''}`,
    advice,
    steps: steps.map((s, i) => `<li class="${i < current ? 'done' : i === current ? 'now' : ''}"><span class="t">${fmtTime(s.t)}</span><span class="what">${s.text}${s.sub ? `<small>${s.sub}</small>` : ''}${i === current && s.detail?.length ? `<details><summary>Show walking directions</summary><ol class="steps">${s.detail.map((d) => `<li>${esc(d)}</li>`).join('')}</ol></details>` : ''}</span></li>`).join(''),
    trains,
  };
}
