// User preferences and saved destinations (localStorage only; nothing leaves the device).
const KEY = 'lc.prefs.v1';
export const DEFAULTS = {
  bufferMin: 10, pace: 'normal', maxWalkMin: 20, maxChanges: 3, stepFree: false,
  eventMode: false, eventAllowanceMin: 15, includeNightBus: true, theme: 'auto',
  reminders: [15, 5, 0], notifications: true, pushEnabled: false,
  pushAuto: true,   // turn background alerts on at the first Find tap; false once the user turns them off
  favLines: [],     // TfL line ids pinned to the home-screen status section
  saved: [],        // [{ label, station: {id, icsId, name, modes, zone}, bufferMin?, pace?, stepFree? , isDefault }]
  recent: [],       // last 5 stations
  onboarded: false, // first-run setup done (or skipped)
  homeOffered: true, // existing users get one offer to make their most recent place Home
};
let state = load();
function load() {
  try {
    const raw = localStorage.getItem(KEY);
    const stored = JSON.parse(raw || '{}');
    // v1.9: first-run setup is for new installs only. Anyone with saved settings has used the app already.
    if (raw && !('onboarded' in stored)) { stored.onboarded = true; stored.homeOffered = false; }
    // v1.4: in-app alerts became the default. Installs from before then saved the old default (off).
    if (!('pushAuto' in stored)) stored.notifications = true;
    // v1.5: walking limit moved from metres to minutes (at a normal 80 m/min pace), snapped to the options.
    if (stored.maxWalkM != null && stored.maxWalkMin == null) {
      const m = stored.maxWalkM / 80;
      stored.maxWalkMin = [5, 10, 15, 20, 30].reduce((a, b) => (Math.abs(b - m) < Math.abs(a - m) ? b : a));
      delete stored.maxWalkM;
    }
    return { ...DEFAULTS, ...stored };
  } catch { return { ...DEFAULTS }; }
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage full / private */ } }

export const prefs = () => state;
export function setPref(k, v) { state = { ...state, [k]: v }; save(); return state; }

export function defaultDestination() { return state.saved.find((s) => s.isDefault) || null; }
export function addRecent(station) {
  state.recent = [station, ...state.recent.filter((s) => s.icsId !== station.icsId)].slice(0, 5); save();
}
export function saveDestination(label, station, makeDefault, extra = {}) {
  let saved = state.saved.filter((s) => s.label !== label);
  if (makeDefault) saved = saved.map((s) => ({ ...s, isDefault: false }));
  saved.push({ label, station, isDefault: !!makeDefault || saved.length === 0, ...extra });
  state.saved = saved; save();
}
export function removeRecent(icsId) { state.recent = state.recent.filter((s) => s.icsId !== icsId); save(); }
export function clearRecents() { state.recent = []; save(); }
export function homeStation() { return (state.saved.find((s) => s.label === 'Home') || state.saved.find((s) => s.isDefault))?.station || null; }
export function setHome(station) { saveDestination('Home', station, true); }
export function removeDestination(label) { state.saved = state.saved.filter((s) => s.label !== label); save(); }

/** Preferences effective for a destination (a saved destination may override buffer/pace/step-free). */
export function effectivePrefs(dest) {
  const s = state.saved.find((d) => d.station.icsId === dest?.icsId) || {};
  return { ...state, bufferMin: s.bufferMin ?? state.bufferMin, pace: s.pace ?? state.pace, stepFree: s.stepFree ?? state.stepFree };
}

// Saved plans for poor or no signal (always shown labelled "Saved", never as live).
// One per destination, the 6 most recent. Each is still checked against the clock before use.
const PLANS = 'lc.plans';
const readPlans = () => { try { return JSON.parse(localStorage.getItem(PLANS) || '[]'); } catch { return []; } };
export function cacheResult(r) {
  const entry = { ...r, savedAt: Date.now() };
  const list = [entry, ...readPlans().filter((p) => p.dest?.icsId !== r.dest?.icsId)].slice(0, 6);
  try { localStorage.setItem(PLANS, JSON.stringify(list)); } catch { try { localStorage.setItem(PLANS, JSON.stringify([entry])); } catch { /* storage full */ } }
}
/** The saved plan for a destination (or the most recent one), if its journey can still be made. */
export function cachedResult(icsId = null, now = Date.now()) {
  const list = readPlans();
  const p = icsId ? list.find((x) => x.dest?.icsId === icsId) : list[0];
  const j = p?.result?.primary;
  if (!j || !(j.deadline?.latestPhysical > now)) return null;
  return p;
}
export function cacheStatus(st) { try { localStorage.setItem('lc.status', JSON.stringify(st)); } catch { /* ignore */ } }
export function cachedStatus() { try { return JSON.parse(localStorage.getItem('lc.status') || 'null'); } catch { return null; } }
