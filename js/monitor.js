// Disruption monitoring while a journey is active. Polls only while the page is visible,
// so it never tracks location or burns API quota in the background.
import { CONFIG } from './config.js';
import * as tfl from './tfl.js';
import { fmtTime } from './time.js';

const BLOCKING = new Set([1, 2, 16]);

export function startMonitor({ getJourney, replan, onStatus }) {
  let statusTimer = 0; let replanTimer = 0; let stopped = false;
  const visible = () => typeof document === 'undefined' || !document.hidden;

  async function checkStatus() {
    const j = getJourney(); if (!j || !visible()) return;
    const ids = j.lines.filter((id) => !/^N?\d/.test(id));
    try {
      const st = await tfl.lineStatus(ids);
      const blocking = st.flatMap((l) => (l.lineStatuses || []).filter((s) => BLOCKING.has(s.statusSeverity)).map(() => l.name));
      onStatus?.({ ok: true, at: Date.now(), lines: st });
      if (blocking.length) await replan(`${blocking.join(', ')} reported closed or suspended.`);
    } catch (e) { onStatus?.({ ok: false, at: Date.now(), error: e }); }
  }
  const loop = (fn, ms, set) => { const t = setTimeout(async () => { if (stopped) return; await fn(); if (!stopped) set(loop(fn, ms, set)); }, ms); return t; };
  statusTimer = loop(checkStatus, CONFIG.statusPollMs, (t) => { statusTimer = t; });
  replanTimer = loop(() => (visible() ? replan(null) : null), CONFIG.replanPollMs, (t) => { replanTimer = t; });
  const onVis = () => { if (visible()) replan(null); };
  document.addEventListener('visibilitychange', onVis);
  return () => { stopped = true; clearTimeout(statusTimer); clearTimeout(replanTimer); document.removeEventListener('visibilitychange', onVis); };
}

/** Human explanation of why the recommendation moved. Returns null when nothing meaningful changed. */
export function explainChange(prev, next, reason, candidates = []) {
  if (!prev || !next) return null;
  const dMin = Math.round((next.deadline.leave - prev.deadline.leave) / 60_000);
  if (prev.key === next.key && Math.abs(dMin) < 1) return null;
  const dir = dMin < 0 ? `${-dMin} minute${dMin === -1 ? '' : 's'} earlier` : `${dMin} minute${dMin === 1 ? '' : 's'} later`;
  const line = prev.firstLeg?.lineName || 'train';
  if (prev.key === next.key) return `Your ${line} departure time has changed. Leave by ${fmtTime(next.deadline.leave)}, which is ${dir}.`;
  if (candidates.some((c) => c.key === prev.key)) {
    return `${reason ? `${reason} ` : ''}A better journey is now recommended. Leave by ${fmtTime(next.deadline.leave)}, which is ${dir}.`;
  }
  const lost = prev.legs.filter((l) => !l.isWalk).map((l) => l.lineName);
  const why = reason ? `${reason} ` : `Your original ${lost.at(-1) || line} connection is no longer available. `;
  return `${why}Your new recommended departure time is ${fmtTime(next.deadline.leave)}, which is ${dir}.`;
}
