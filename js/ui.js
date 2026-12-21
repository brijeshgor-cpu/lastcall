// Interface components: pure render helpers that return HTML strings or update known nodes.
import { fmtTime, fmtDuration } from './time.js';
import { lineColour, MODE_NAMES } from './lines.js';

export const $ = (s) => document.querySelector(s);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const cleanName = (n) => (n || '').replace(/ (Underground|Rail|DLR|Overground|Tram|Elizabeth line) Station$/, '').replace(/ Station$/, '');

export function metres(m) { return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 10) * 10} m`; }

export function lineTag(leg) {
  const name = leg.isBus ? `Bus ${leg.lineName}` : leg.mode === 'tube' ? `${leg.lineName} line` : leg.lineName || MODE_NAMES[leg.mode];
  return `<span class="line-tag" style="--lc:${lineColour(leg.lineId, leg.mode)}">${esc(name.replace(/ line line$/, ' line'))}</span>`;
}

/** Dark or white text for a line colour, by relative luminance (Circle, Jubilee, Waterloo & City need dark). */
export function inkFor(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return '#fff';
  const [r, g, b] = [0, 2, 4].map((i) => { const c = parseInt(m[1].slice(i, i + 2), 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.36 ? '#12161D' : '#fff';
}

export function lpill(leg) {
  const c = lineColour(leg.lineId, leg.mode);
  const name = leg.isBus ? `Bus ${leg.lineName}` : leg.lineName || MODE_NAMES[leg.mode];
  return `<span class="lpill" style="--lc:${c};--lci:${inkFor(c)}">${esc(name)}</span>`;
}

const WALK_ICON = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="13" cy="4" r="2"/><path d="m9 20 3-6 3 3v4M7 12l3-4 4 1 2 4"/></svg>';

/** One-line route: walk minutes › line pills › arrival time. */
export function stripHtml(j) {
  const parts = [`<span class="seg-walk" aria-label="${Math.round(j.accessWalkMin)} minute walk">${WALK_ICON}${Math.round(j.accessWalkMin)}</span>`];
  j.legs.filter((l) => !l.isWalk).forEach((l) => parts.push(lpill(l)));
  parts.push(`<span class="end">${fmtTime(j.arrival)}</span>`);
  return parts.join('<span class="arr" aria-hidden="true">›</span>');
}

/** Three key facts: first train, walk, arrival. */
export function factsHtml(j) {
  const live = j.live.firstConfirmed ? ' <span class="livedot">Live</span>' : '';
  const rows = [
    ['Train', fmtTime(j.firstDep), cleanName(j.departureStation.name), live],
    ['Walk', `${Math.round(j.accessWalkMin)} min`, `${metres(j.accessWalkM)}${j.accessWalkApprox ? ' approx.' : ''}`, ''],
    ['Arrive', fmtTime(j.arrival), j.changes === 0 ? 'Direct' : `${j.changes} change${j.changes > 1 ? 's' : ''}`, ''],
  ];
  return rows.map(([k, v, sub, extra]) => `<div class="fact"><div class="k">${k}${extra}</div><div class="v">${esc(v)}</div><div class="s">${esc(sub)}</div></div>`).join('');
}

export function timelineHtml(j, destName) {
  const items = [];
  const walkSeg = (t, what, sub) => items.push({ t, what, sub });
  items.push({ t: j.deadline.leave, what: '<strong>Leave</strong> your current location', sub: j.deadline.parts.buffer || j.deadline.parts.event ? `Includes ${j.deadline.parts.buffer + j.deadline.parts.event} min of buffer` : '', walk: true });
  // Leaving at the deadline puts you at the station walk-minutes later, with the buffer still in hand.
  walkSeg(j.deadline.leave + (j.accessWalkMin + j.deadline.parts.event) * 60_000, `Arrive at ${esc(cleanName(j.departureStation.name))}`,
    `${metres(j.accessWalkM)} walk${j.accessWalkApprox ? ' (approximate)' : ''}${j.accessEntrance && cleanName(j.accessEntrance) !== cleanName(j.departureStation.name) ? ` · ${esc(j.accessEntrance)}` : ''}${j.stationAccessMin ? ` · incl. ${j.stationAccessMin} min inside the station` : ''}`);
  const transit = j.legs.filter((l) => !l.isWalk);
  transit.forEach((l, i) => {
    const plat = (i === 0 && j.live.platform) || l.from.platform;
    const live = i === 0 && j.live.firstConfirmed ? '<span class="badge live">Live</span>' : '<span class="badge">Scheduled</span>';
    items.push({ t: l.dep, what: `${i === 0 ? 'Board' : 'Change to'} ${lineTag(l)} ${live}`, sub: [l.direction && `towards ${esc(cleanName(l.direction))}`, plat && esc(plat), i > 0 && j.connections[i - 1] ? `${Math.round(j.connections[i - 1].walkMin)} min interchange, ${Math.max(0, Math.round(j.connections[i - 1].marginMin))} min spare` : ''].filter(Boolean).join(' · '), colour: lineColour(l.lineId, l.mode) });
    const last = i === transit.length - 1;
    items.push({ t: last ? j.arrival : l.arr, what: last ? `Arrive at <strong>${esc(cleanName(destName || l.to.name))}</strong>` : `Arrive at ${esc(cleanName(l.to.name))}`, sub: last && j.arrival > l.arr ? 'Includes walking to the station exit' : '', colour: lineColour(l.lineId, l.mode), end: last });
  });
  return items.map((it, idx) => {
    const next = items[idx + 1];
    const seg = next?.colour && !it.end ? `style="--seg:${next.colour}"` : '';
    const walk = !next?.colour && !it.end ? ' walk' : '';
    return `<li><span class="t">${fmtTime(it.t)}</span><span class="rail${walk}" ${seg}><i style="--dot:${it.colour || 'var(--muted)'}"></i></span><span class="what">${it.what}${it.sub ? `<small>${it.sub}</small>` : ''}</span></li>`;
  }).join('');
}

export function warningsHtml(j, extra = []) {
  const ws = [...j.warnings, ...extra];
  return ws.map((w) => `<div class="w ${w.kind === 'closure' ? 'closure' : w.kind === 'note' ? 'note' : ''}">${w.line ? `<strong>${esc(w.line)}:</strong> ` : ''}${esc(w.text)}</div>`).join('');
}

export function altHtml(o, destName) {
  const j = o.j;
  const nets = j.modes.map((m) => MODE_NAMES[m] || m).join(', ');
  const ws = j.warnings.slice(0, 2).map((w) => `<p>⚠ ${esc(w.text)}</p>`).join('');
  const atMode = j.deadline.latestLeave != null;
  return `<div class="alt"><h3>${esc(o.label)}</h3>
    <div class="big">${atMode ? `Arrive ${fmtTime(j.arrival)}` : `Leave ${fmtTime(j.deadline.leave)}`}</div>
    <p>${esc(cleanName(j.departureStation.name))} · ${metres(j.accessWalkM)} walk${j.accessWalkApprox ? ' (approx.)' : ''}</p>
    <p>Train ${fmtTime(j.firstDep)} → arrive ${fmtTime(j.arrival)} · ${j.changes === 0 ? 'direct' : `${j.changes} change${j.changes > 1 ? 's' : ''}`} · ${esc(nets)}</p>
    <p>${j.legs.filter((l) => !l.isWalk).map(lineTag).join(' → ')}</p>
    ${o.note ? `<p><strong>${esc(o.note)}</strong></p>` : ''}${ws}
    <button class="secondary" data-use="${esc(j.key)}" type="button">Use this journey</button></div>`;
}

export function nightOptionHtml(j, now = Date.now()) {
  const transit = j.legs.filter((l) => !l.isWalk);
  return `<div class="alt"><h3>${j.hasNightBus ? 'Night bus' : j.hasBus ? 'Bus and rail' : 'Rail'}${j.nextDay ? ' · tomorrow morning' : ''}</h3>
    <div class="big">${j.deadline.leave <= now ? 'Leave now' : `Leave ${fmtTime(j.deadline.leave)}`}</div>
    ${j.deadline.leave <= now ? `<p>Less than your ${j.deadline.parts.buffer} min buffer remains; you need to leave by ${fmtTime(j.deadline.latestPhysical)} at the latest.</p>` : ''}
    <p>${transit.map(lineTag).join(' → ')}</p>
    <p>Depart ${fmtTime(j.firstDep)} from ${esc(cleanName(j.departureStation.name))} · arrive ${fmtTime(j.arrival)} · ${fmtDuration((j.arrival - j.firstDep) / 60000 + j.accessWalkMin)}</p>
    <p>Source: TfL Journey Planner (timetable${j.legs.some((l) => l.delayMin) ? ' with live adjustments' : ''})</p></div>`;
}

export function seg(name, options, value) {
  return `<div class="seg" data-seg="${name}">${options.map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${String(v) === String(value)}">${l}</button>`).join('')}</div>`;
}
