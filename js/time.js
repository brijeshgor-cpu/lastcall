// Europe/London time handling. All internal times are epoch milliseconds (UTC instants).
// TfL Journey Planner returns London wall-clock strings without an offset ("2026-12-21T23:42:00"),
// so every conversion goes through the IANA zone rather than the device zone.

export const TZ = 'Europe/London';
const MIN = 60_000;

const partsFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', weekday: 'short',
});

export function londonParts(epoch) {
  const out = {};
  for (const p of partsFmt.formatToParts(new Date(epoch))) out[p.type] = p.value;
  return {
    y: +out.year, m: +out.month, d: +out.day,
    h: +out.hour % 24, mi: +out.minute, s: +out.second, wd: out.weekday,
  };
}

/** Offset of London from UTC at an instant, in ms (0 in GMT, 3 600 000 in BST). */
export function londonOffset(epoch) {
  const p = londonParts(epoch);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s);
  return Math.round((asUtc - Math.floor(epoch / 1000) * 1000) / MIN) * MIN;
}

/** London wall-clock → epoch. Handles BST/GMT. Times inside the spring-forward gap move forward an hour. */
export function londonToEpoch(y, m, d, h = 0, mi = 0, s = 0) {
  const guess = Date.UTC(y, m - 1, d, h, mi, s);
  let t = guess - londonOffset(guess);
  const off2 = londonOffset(t);
  if (guess - off2 !== t) t = guess - off2;
  return t;
}

/** Parse a TfL date-time string. Strings without offset are London local time. */
export function parseTfl(str) {
  if (!str) return NaN;
  if (/[zZ]|[+-]\d\d:?\d\d$/.test(str)) return Date.parse(str);
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/.exec(str);
  if (!m) return NaN;
  return londonToEpoch(+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] || 0));
}

const pad = (n) => String(n).padStart(2, '0');

export function tflDate(epoch) { const p = londonParts(epoch); return `${p.y}${pad(p.m)}${pad(p.d)}`; }
export function tflTime(epoch) { const p = londonParts(epoch); return `${pad(p.h)}${pad(p.mi)}`; }
export function fmtTime(epoch) { const p = londonParts(epoch); return `${pad(p.h)}:${pad(p.mi)}`; }
export function isoDate(epoch) { const p = londonParts(epoch); return `${p.y}-${pad(p.m)}-${pad(p.d)}`; }

/** "01:24:00" style countdown; negative durations shown with a leading minus. */
export function fmtCountdown(ms) {
  const neg = ms < 0; let s = Math.floor(Math.abs(ms) / 1000);
  const h = Math.floor(s / 3600); s -= h * 3600; const m = Math.floor(s / 60); s -= m * 60;
  return `${neg ? '−' : ''}${pad(h)}:${pad(m)}:${pad(s)}`;
}

/**
 * Countdown for display: minutes are what people act on, so seconds only appear in the last 2 minutes.
 * Rounds down, so the figure never promises more time than there is.
 * Returns { num, unit, text } e.g. { num: '23', unit: 'min' }, { num: '1 h 40', unit: 'min' }, { num: '1:42', unit: '' }.
 */
export function fmtLeft(ms) {
  if (ms <= 0) return { num: '0', unit: 'min', text: '0 min' };
  const s = Math.floor(ms / 1000);
  if (s < 120) { const v = `${Math.floor(s / 60)}:${pad(s % 60)}`; return { num: v, unit: '', text: `${v} min` }; }
  const m = Math.floor(s / 60);
  if (m < 60) return { num: String(m), unit: 'min', text: `${m} min` };
  const v = `${Math.floor(m / 60)} h ${pad(m % 60)}`;
  return { num: v, unit: 'min', text: `${Math.floor(m / 60)} h ${m % 60} min` };
}

/** Next time the London clock reads hh:mm, from `now` (a minute's grace, so "now" counts as today). */
export function nextOccurrence(h, mi, now = Date.now()) {
  const p = londonParts(now);
  let t = londonToEpoch(p.y, p.m, p.d, h, mi);
  if (t < now - 60_000) { const q = londonParts(now + 24 * 3600_000); t = londonToEpoch(q.y, q.m, q.d, h, mi); }
  return t;
}

export function fmtDuration(min) {
  min = Math.round(min);
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${pad(min % 60)}`;
}

/** Add whole calendar days to a y/m/d triple. */
function addDays(y, m, d, n) {
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

// Transport "service night" boundary. Services up to 04:30 belong to the previous evening.
export const SERVICE_DAY_BOUNDARY = { h: 4, mi: 30 };

/**
 * The transport service night an instant belongs to.
 * 00:30 on Saturday → service date Friday, ends Saturday 04:30.
 */
export function serviceNight(epoch) {
  const p = londonParts(epoch);
  const early = p.h < SERVICE_DAY_BOUNDARY.h || (p.h === SERVICE_DAY_BOUNDARY.h && p.mi < SERVICE_DAY_BOUNDARY.mi);
  const sd = early ? addDays(p.y, p.m, p.d, -1) : { y: p.y, m: p.m, d: p.d };
  const next = addDays(sd.y, sd.m, sd.d, 1);
  const weekday = new Date(Date.UTC(sd.y, sd.m - 1, sd.d)).getUTCDay(); // 0 Sun … 6 Sat
  const serviceDate = `${sd.y}-${pad(sd.m)}-${pad(sd.d)}`;
  return {
    serviceDate,
    weekday,
    end: londonToEpoch(next.y, next.m, next.d, SERVICE_DAY_BOUNDARY.h, SERVICE_DAY_BOUNDARY.mi),
    isFriOrSatNight: weekday === 5 || weekday === 6,
    bankHoliday: BANK_HOLIDAYS_EW[serviceDate] || null,
    nextIsBankHoliday: BANK_HOLIDAYS_EW[`${next.y}-${pad(next.m)}-${pad(next.d)}`] || null,
  };
}

// England & Wales bank holidays (GOV.UK). Used only for on-screen context; TfL's planner already
// applies the correct timetable for the date queried. Extend yearly or fetch www.gov.uk/bank-holidays.json.
export const BANK_HOLIDAYS_EW = {
  '2026-01-01': "New Year's Day", '2026-04-03': 'Good Friday', '2026-04-06': 'Easter Monday',
  '2026-05-04': 'Early May bank holiday', '2026-05-25': 'Spring bank holiday',
  '2026-08-31': 'Summer bank holiday', '2026-12-25': 'Christmas Day', '2026-12-28': 'Boxing Day (substitute)',
  '2027-01-01': "New Year's Day", '2027-03-26': 'Good Friday', '2027-03-29': 'Easter Monday',
  '2027-05-03': 'Early May bank holiday', '2027-05-31': 'Spring bank holiday',
  '2027-08-30': 'Summer bank holiday', '2027-12-27': 'Christmas Day (substitute)', '2027-12-28': 'Boxing Day (substitute)',
};

export const minutes = (n) => n * MIN;

/** Epoch → TfL-style London local string "YYYY-MM-DDTHH:MM:SS" (used by mocks and tests). */
export function toTflLocal(epoch) {
  const p = londonParts(epoch);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}T${pad(p.h)}:${pad(p.mi)}:${pad(p.s)}`;
}

/** Service-night minutes (may exceed 1440 after midnight) → epoch, for a given service date "YYYY-MM-DD". */
export function serviceMinuteToEpoch(serviceDate, minute) {
  const [y, m, d] = serviceDate.split('-').map(Number);
  const extra = Math.floor(minute / 1440); const t = addDays(y, m, d, extra); const r = minute - extra * 1440;
  return londonToEpoch(t.y, t.m, t.d, Math.floor(r / 60), r % 60);
}
