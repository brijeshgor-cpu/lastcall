// Line status for the TfL rail network (Tube, Elizabeth line, Overground, DLR, Trams).
import * as tfl from './tfl.js';

// Display order. Ids are TfL line ids (verified against the live API, Dec 2026).
export const STATUS_LINES = [
  ['bakerloo', 'Bakerloo'], ['central', 'Central'], ['circle', 'Circle'], ['district', 'District'],
  ['hammersmith-city', 'Hammersmith & City'], ['jubilee', 'Jubilee'], ['metropolitan', 'Metropolitan'],
  ['northern', 'Northern'], ['piccadilly', 'Piccadilly'], ['victoria', 'Victoria'], ['waterloo-city', 'Waterloo & City'],
  ['elizabeth', 'Elizabeth line'],
  ['liberty', 'Liberty'], ['lioness', 'Lioness'], ['mildmay', 'Mildmay'], ['suffragette', 'Suffragette'],
  ['weaver', 'Weaver'], ['windrush', 'Windrush'],
  ['dlr', 'DLR'], ['tram', 'Tram'],
];
export const GROUPS = [
  ['Underground', ['bakerloo', 'central', 'circle', 'district', 'hammersmith-city', 'jubilee', 'metropolitan', 'northern', 'piccadilly', 'victoria', 'waterloo-city']],
  ['Elizabeth line', ['elizabeth']],
  ['Overground', ['liberty', 'lioness', 'mildmay', 'suffragette', 'weaver', 'windrush']],
  ['DLR and Trams', ['dlr', 'tram']],
];

const ALERT = new Set([1, 2, 3, 4, 5, 11, 16]); // closed, suspended, part suspended/closed, not running
const WARN = new Set([6, 7, 9, 14, 15, 17]);    // delays, reduced service, diverted, issues reported
const OK = new Set([10, 18, 19]);               // good service, no issues, information
// 20 "Service Closed" = finished for the night; 0 "Special Service".

function tone(sev) {
  if (ALERT.has(sev)) return 'alert';
  if (WARN.has(sev)) return 'warn';
  if (OK.has(sev)) return 'ok';
  return 'muted';
}
const rank = { alert: 0, warn: 1, muted: 2, ok: 3 };

/** One summary per line: the most serious current status, plus every reason text. */
export function summarise(raw) {
  const byId = new Map(raw.map((l) => [l.id, l]));
  return STATUS_LINES.map(([id, name]) => {
    const l = byId.get(id);
    if (!l) return { id, name, tone: 'muted', text: 'No information', reasons: [] };
    const sts = (l.lineStatuses || []).map((s) => ({ sev: s.statusSeverity, text: s.statusSeverityDescription, reason: (s.reason || '').trim(), tone: tone(s.statusSeverity),
      periods: (s.validityPeriods || []).map((v) => ({ from: Date.parse(v.fromDate), to: Date.parse(v.toDate) })).filter((v) => Number.isFinite(v.from) && Number.isFinite(v.to)) }));
    sts.sort((a, b) => rank[a.tone] - rank[b.tone]);
    const top = sts[0] || { tone: 'muted', text: 'No information' };
    const texts = [...new Set(sts.filter((s) => s.tone === top.tone).map((s) => s.text))];
    // details: one entry per distinct status, worst first, for the line detail sheet.
    const seen = new Set();
    const details = sts.filter((s) => { const k = s.text + s.reason; if (seen.has(k)) return false; seen.add(k); return true; });
    return { id, name, tone: top.tone, text: texts.join(', '), reasons: [...new Set(sts.map((s) => s.reason).filter(Boolean))], details };
  });
}

export async function fetchStatus(api = tfl) {
  const raw = await api.lineStatus(STATUS_LINES.map(([id]) => id));
  return { at: Date.now(), lines: summarise(raw) };
}
