// LastCall controller: wires services to the interface.
import * as tfl from './tfl.js';
import { CONFIG } from './config.js';
import { fmtTime, fmtLeft, londonParts, londonToEpoch, nextOccurrence, isoDate } from './time.js';
import { planLastJourney, planAtTime, planNightOptions, planFirstTrain, atDeadline, PACE } from './planner.js';
import { goHtml, relevantArrivals } from './go.js';
import { deadlineFor, statusAt } from './deadline.js';
import { getPosition, permissionState, inCoverage } from './location.js';
import { startCountdown } from './countdown.js';
import { startMonitor, explainChange } from './monitor.js';
import * as notify from './notify.js';
import * as push from './push.js';
import { shareText, share } from './share.js';
import * as P from './prefs.js';
import { APP_VERSION } from './version.js';
import { fetchStatus, GROUPS } from './status.js';
import { lineColour } from './lines.js';
import { runSetup } from './setup.js';
import { $, esc, cleanName, lpill, factsHtml, stripHtml, timelineHtml, warningsHtml, altHtml, nightOptionHtml, seg, metres } from './ui.js';
import * as native from './native.js';
import * as plus from './plus.js';
const NATIVE = native.isNative();

// ---------- mock mode (development only, always bannered) ----------
const params = new URLSearchParams(location.search);
const MOCK = params.has('mock');
let api = tfl; let clockOffset = 0;
if (MOCK) {
  const { mockApi, makeMockNetwork } = await import('./mock.js');
  // ?night=20: continuous night service that takes 20 min longer once the day timetable ends.
  api = mockApi(makeMockNetwork(params.has('night') ? { nightService: true, nightExtra: +params.get('night') || 0 } : {}));
  const atParam = params.get('at'); // e.g. ?mock=1&at=23:30
  if (atParam) {
    const [h, m] = atParam.split(':').map(Number); const p = londonParts(Date.now());
    clockOffset = londonToEpoch(p.y, p.m, p.d, h, m) - Date.now();
  }
}
const now = () => Date.now() + clockOffset;

const MIN_MS = 60_000;
const HOME_ICO = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11 12 4l9 7v9h-6v-6H9v6H3z"/></svg>';
const PIN_ICO = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7-6-7-11a7 7 0 0 1 14 0c0 5-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/></svg>';
/** "1 hour 12 minutes", "20 minutes", "less than a minute": for screen readers, at minute precision. */
function spoken(ms) {
  const m = Math.floor(Math.max(0, ms) / MIN_MS); if (m < 1) return 'less than a minute';
  const h = Math.floor(m / 60); const mm = m % 60;
  return [h && `${h} hour${h > 1 ? 's' : ''}`, mm && `${mm} minute${mm > 1 ? 's' : ''}`].filter(Boolean).join(' ');
}
const mss = (ms) => { const t = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };

// ---------- state ----------
const S = { wantAwake: true, wake: null, lnDismissed: null, leaveAt: null, view: 'home', goStart: 0, going: false, goLive: null, stopGo: null, lineStatus: null, origin: null, dest: null, result: null, journey: null, chosenKey: null, stopCountdown: null, stopMonitor: null, lastReplan: 0, cached: false, statusAt: 0 };

// ---------- boot ----------
$('#appVersion').textContent = `v${APP_VERSION} · Powered by TfL Open Data`; $('#homeVer').textContent = `LastCall v${APP_VERSION} · Powered by TfL Open Data`;
applyTheme();
if (MOCK) banner('MOCK DATA — synthetic services for development. Not real TfL information.', 'mock');
registerSW();
plus.init(); plus.onChange(() => { renderChips(); if (S.journey) renderRemind(); });
bindHome();
bindJourney();
window.addEventListener('online', updateDataStatus); window.addEventListener('offline', updateDataStatus);
updateDataStatus();
init();

async function init() {
  if (!P.prefs().onboarded && (!MOCK || params.has('setup'))) {
    runSetup({ api, tfl, push, notify, mock: MOCK, onDone: (home) => { if (home) setDest(home); renderChips(); renderStatus(); refreshStatus(); } });
    return;
  }
  const def = P.defaultDestination();
  const pre = def?.station || P.prefs().recent[0]; // default home, else the last station used
  if (pre) setDest(pre);
  renderChips();
  offerHome(); renderPlanNote();
  if (!navigator.onLine) {
    const c = P.cachedResult(def?.station?.icsId || pre?.icsId) || P.cachedResult();
    if (c) { showSaved(c); return; }
  }
  // Returning user: saved home + location already permitted → plan immediately.
  if (def && (MOCK || (await permissionState()) === 'granted')) findLastTrain();
}

// ---------- home ----------
function bindHome() {
  $('#btnSettings').onclick = openSettings;
  $('#btnLocation').onclick = openLocationSheet;
  $('#btnFind').onclick = () => findLastTrain();
  $('#btnAllLines').onclick = openStatusSheet;
  $('#btnWhen').onclick = openWhenSheet;
  $('#chipsLabel').onclick = () => openPlacesSheet();
  renderWhen();
  refreshStatus();
  setInterval(() => { if (!document.hidden && !$('#viewHome').hidden) refreshStatus(); }, 120_000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && S.lineStatus && Date.now() - S.lineStatus.at > 60_000) refreshStatus(); });
  let t = 0;
  $('#destInput').addEventListener('input', (e) => { clearTimeout(t); const q = e.target.value.trim(); t = setTimeout(() => renderDestList(q), 220); });
  $('#destInput').addEventListener('focus', () => {
    // Search mode: hide everything but the card and results, and keep the card at the top above the keyboard.
    $('#viewHome').classList.add('searching'); window.scrollTo(0, 0);
    const q = $('#destInput').value.trim(); if (S.dest && q === cleanName(S.dest.name)) $('#destInput').select(); else renderDestList(q);
  });
  $('#destInput').addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== $('#destInput')) endSearch(); }, 250));
  $('#destInput').addEventListener('keydown', (e) => { if (e.key === 'Escape') { $('#destList').innerHTML = ''; e.target.blur(); } });
}

// Saved places first, then recent stations: one tap to set the destination.
function endSearch() {
  $('#viewHome').classList.remove('searching'); $('#destList').innerHTML = '';
  if (S.dest && !$('#destInput').value.trim()) $('#destInput').value = cleanName(S.dest.name);
}

// Home is always the first chip; then other saved places, then recents, three chips in all.
function renderChips() {
  const pr = P.prefs(); const seen = new Set(); const items = [];
  const home = P.homeStation();
  if (home) { seen.add(home.icsId); P.homes().forEach((h) => seen.add(h.station.icsId)); items.push({ s: home, label: 'Home', home: true }); }
  for (const r of pr.recent) { if (items.length >= 3) break; if (!seen.has(r.icsId)) { seen.add(r.icsId); items.push({ s: r, label: cleanName(r.name), recent: true }); } }
  const box = $('#chips'); items.splice(3);
  $('#chipsWrap').hidden = false;
  box.innerHTML = items.map((it, i) => `<button class="chip-btn${it.home ? ' home' : ''}" type="button" data-i="${i}" aria-pressed="${it.home ? P.isHome(S.dest?.icsId) || S.dest?.icsId === it.s.icsId : S.dest?.icsId === it.s.icsId}" aria-label="${esc(it.home ? `Home, ${P.homes().map((h) => cleanName(h.station.name)).join(' or ') || cleanName(it.s.name)}` : cleanName(it.s.name))}">${it.home ? HOME_ICO : PIN_ICO}${esc(it.label)}</button>`).join('')
    + (items.length ? '' : '<button class="chip-btn add" type="button" data-sethome>+ Set home</button>');
  box.querySelectorAll('[data-i]').forEach((b) => {
    b.onclick = () => { if (b.dataset.long) { delete b.dataset.long; return; } setDest(items[+b.dataset.i].s); $('#destList').innerHTML = ''; };
    longPress(b, () => { b.dataset.long = '1'; openPlacesSheet(); });
  });
  const add = box.querySelector('[data-sethome]'); if (add) add.onclick = () => openPlacesSheet(true);
}
function longPress(el, fn) {
  let t = 0; let x = 0; let y = 0;
  el.addEventListener('pointerdown', (e) => { x = e.clientX; y = e.clientY; t = setTimeout(() => { t = 0; navigator.vibrate?.(10); fn(); }, 550); });
  const cancel = () => { clearTimeout(t); t = 0; };
  el.addEventListener('pointerup', cancel); el.addEventListener('pointercancel', cancel); el.addEventListener('pointerleave', cancel);
  el.addEventListener('pointermove', (e) => { if (Math.abs(e.clientX - x) + Math.abs(e.clientY - y) > 10) cancel(); });
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}

// Existing users (who never saw first-run setup) are offered their most recent place as Home, once.
function offerHome() {
  const pr = P.prefs(); const r = pr.recent[0];
  if (pr.homeOffered || P.homeStation() || !r) return;
  const n = $('#homeNote');
  n.innerHTML = `<div class="offer"><span>Make <b>${esc(cleanName(r.name))}</b> your Home? It stays one tap away.</span><span class="offer-b"><button class="link" type="button" id="offNo">No thanks</button><button class="secondary" type="button" id="offYes">Make home</button></span></div>`;
  const done = () => { P.setPref('homeOffered', true); n.innerHTML = ''; renderChips(); };
  n.querySelector('#offYes').onclick = () => { P.setHome(r); done(); };
  n.querySelector('#offNo').onclick = done;
}

// Your places: change Home, remove recents (swipe or the remove button), make a recent Home.
function openPlacesSheet(searchHome = false) {
  const hs = P.homes(); const full = hs.length >= P.MAX_HOMES;
  const locked = hs.length >= 1 && !plus.hasPlus(); // a second home needs Plus in the app
  const recents = P.prefs().recent.filter((r) => !P.isHome(r.icsId));
  const mode = (s) => [...new Set((s.modes || []).filter((m) => m !== 'bus').map(modeShort))].join(', ');
  const placeRow = (s, i) => `<div class="swipe" data-r="${i}"><div class="place" data-row><span class="ic" aria-hidden="true">${PIN_ICO}</span><span class="tx"><b>${esc(cleanName(s.name))}</b><small>${esc(['Station', mode(s)].filter(Boolean).join(' · '))}</small></span>
      ${full ? '' : `<button class="pin" type="button" data-home="${i}">${hs.length ? 'Add to home' : 'Make home'}</button>`}<button class="sr-only" type="button" data-del="${i}">Remove ${esc(cleanName(s.name))}</button></div><button class="del" type="button" data-del="${i}" tabindex="-1" aria-hidden="true">Delete</button></div>`;
  openSheet('Your places', `
    <div class="sh-l">Home</div>
    ${hs.map((h, i) => `<div class="home-card"><div class="place homep"><span class="ic" aria-hidden="true">${HOME_ICO}</span><span class="tx"><b>${esc(cleanName(h.station.name))}</b><small>${esc(['Station', mode(h.station)].filter(Boolean).join(' · '))}</small></span><button class="link" type="button" data-rmhome="${i}" aria-label="Remove ${esc(cleanName(h.station.name))} from home">Remove</button></div>
</div>`).join('')}
    ${full ? '' : `<button class="secondary" type="button" id="chHome" style="width:100%">${hs.length ? '+ Add another home station' : 'Set your home station'}${locked ? ' <span class="plus-tag">Plus</span>' : ''}</button>`}
    ${locked && hs.length > 1 ? `<p class="hint" style="text-align:left">Only ${esc(cleanName(hs[0].station.name))} is used without LastCall Plus.</p>` : ''}
    ${hs.length > 1 && !locked ? '<p class="hint" style="text-align:left">LastCall checks all your home stations and picks the best each night.</p>' : ''}
    <div id="homeSearch" hidden><input class="text-in" id="hq" type="search" enterkeyhint="search" autocomplete="off" placeholder="Home station" aria-label="Home station"><ul class="list" id="hl"></ul></div>
    <div class="sh-l">Recent</div>
    <div class="stack" id="recList">${recents.map(placeRow).join('') || '<p class="meta">No recent places.</p>'}</div>
    ${recents.length ? '<p class="hint">Swipe left to remove · <button class="link" type="button" id="clrRec">Clear all recents</button></p>' : ''}`, (b) => {
    const refresh = () => { renderChips(); openPlacesSheet(); };
    const hs = b.querySelector('#homeSearch'); const hq = b.querySelector('#hq'); const hl = b.querySelector('#hl');
    const showSearch = () => { hs.hidden = false; sheet.classList.add('full'); hq.focus(); };
    const ch = b.querySelector('#chHome'); if (ch) ch.onclick = () => (locked ? openPlusSheet('homes', () => openPlacesSheet(true)) : showSearch());
    b.querySelectorAll('[data-rmhome]').forEach((x) => { x.onclick = () => { P.setHomes(hs.filter((_, i) => i !== +x.dataset.rmhome)); refresh(); }; });
    let t = 0;
    hq.oninput = () => { clearTimeout(t); const v = hq.value.trim(); if (v.length < 2) { hl.innerHTML = ''; return; } t = setTimeout(async () => {
      try { const res = await api.searchStations(v); hl.innerHTML = res.length ? res.map((x) => stationLi(x)).join('') : '<li class="group">No matching London stations</li>';
        hl.querySelectorAll('li[data-id]').forEach((li) => { li.onclick = () => { const x = res.find((y) => y.icsId === li.dataset.id); if (x) { P.addHome(x); P.setPref('homeOffered', true); sheet.classList.remove('full'); refresh(); } }; });
      } catch (e) { hl.innerHTML = `<li class="group">${esc(errorText(e))}</li>`; }
    }, 250); };
    b.querySelectorAll('[data-home]').forEach((x) => { x.onclick = () => {
      const add = () => { P.addHome(recents[+x.dataset.home]); P.setPref('homeOffered', true); refresh(); };
      if (locked) openPlusSheet('homes', add); else add();
    }; });
    b.querySelectorAll('[data-del]').forEach((x) => { x.onclick = () => { P.removeRecent(recents[+x.dataset.del].icsId); refresh(); }; });
    const clr = b.querySelector('#clrRec'); if (clr) clr.onclick = () => { P.clearRecents(); refresh(); };
    b.querySelectorAll('.swipe').forEach(swipeRow);
    if (searchHome) showSearch();
  });
  sheet.addEventListener('close', () => sheet.classList.remove('full'), { once: true });
}
function swipeRow(row) {
  const el = row.querySelector('[data-row]'); const W = 92; let x0 = null; let dx = 0; let open = false;
  let moved = false;
  el.addEventListener('pointerdown', (e) => { x0 = e.clientX; dx = 0; moved = false; el.style.transition = 'none'; });
  // A drag that starts on "Make home" must not also press it.
  el.addEventListener('click', (e) => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
  el.addEventListener('pointermove', (e) => {
    if (x0 == null) return; dx = e.clientX - x0;
    if (Math.abs(dx) > 6 && !moved) { moved = true; el.setPointerCapture?.(e.pointerId); }
    el.style.transform = `translateX(${Math.max(-W - 20, Math.min(0, (open ? -W : 0) + dx))}px)`;
  });
  const end = () => { if (x0 == null) return; x0 = null; el.style.transition = '';
    const pos = (open ? -W : 0) + dx; open = pos < -W / 2; el.style.transform = open ? `translateX(${-W}px)` : ''; row.classList.toggle('open', open); };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
}

async function renderDestList(q) {
  const list = $('#destList');
  if (q.length < 2) { list.innerHTML = ''; return; }
  try {
    const res = await api.searchStations(q);
    list.innerHTML = res.length ? res.map((s) => stationLi(s)).join('') : '<li class="group">No matching London stations</li>';
    bindStationLis(list, res);
  } catch (e) { list.innerHTML = `<li class="group">Station search failed: ${esc(e.message)}</li>`; }
}
function stationLi(s, sub) {
  const nets = (s.modes || []).filter((m) => m !== 'bus').map((m) => `<span class="chip">${esc(modeShort(m))}</span>`).join(' ');
  return `<li role="option" data-id="${esc(s.icsId)}"><span><span>${esc(cleanName(s.name))}</span>${sub ? `<div class="sub">${esc(sub)}</div>` : s.zone ? `<div class="sub">Zone ${esc(s.zone)}</div>` : ''}</span><span>${nets}</span></li>`;
}
function bindStationLis(list, stations) {
  list.querySelectorAll('li[data-id]').forEach((li) => { li.onclick = () => { const s = stations.find((x) => x.icsId === li.dataset.id); if (s) { setDest(s); list.innerHTML = ''; } }; });
}
const TRAIN_ICO = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="3" width="14" height="13" rx="3"/><path d="M5 10h14M9 20l-2 2M15 20l2 2M8 16l-1 4h10l-1-4"/><circle cx="9" cy="13" r=".6"/><circle cx="15" cy="13" r=".6"/></svg>';
const BUS_ICO = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17V7a2 2 0 0 1 2-2h12.5a2 2 0 0 1 1.8 1.1L21 10v7h-2"/><path d="M15 17H9"/><path d="M3 11h18M8 5v6M13 5v6"/><circle cx="6.5" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/></svg>';
/** A "Where are you?" result: train stations get a train icon and their networks so they stand out. */
function placeLi(p, i) {
  const ico = p.kind === 'rail' ? TRAIN_ICO : p.kind === 'bus' ? BUS_ICO : PIN_ICO;
  const tags = p.kind === 'rail' ? [...new Set(p.modes.map(modeShort))].map((m) => `<span class="chip rail">${esc(m)}</span>`).join(' ') : p.type ? `<span class="chip">${esc(p.type)}</span>` : '';
  const what = p.kind === 'rail' ? `Station: ${[...new Set(p.modes.map(modeShort))].join(', ')}` : p.type;
  return `<li data-i="${i}" class="pl ${p.kind || ''}" aria-label="${esc(`${p.title || p.name}${p.area ? `, ${p.area}` : ''}${what ? `. ${what}` : ''}`)}"><span class="pl-ic" aria-hidden="true">${ico}</span><span class="pl-tx"><span>${esc(p.title || p.name)}</span>${p.area ? `<div class="sub">${esc(p.area)}</div>` : ''}</span><span class="pl-tags">${tags}</span></li>`;
}
function modeShort(m) { return ({ tube: 'Tube', overground: 'Overground', 'elizabeth-line': 'Elizabeth', dlr: 'DLR', tram: 'Tram', 'national-rail': 'Rail' })[m] || m; }

function setDest(s) {
  S.dest = s; $('#destInput').value = cleanName(s.name); $('#btnFind').disabled = false;
  $('#homeNote').textContent = ''; $('#destInput').blur(); endSearch(); renderChips(); renderPlanNote();
}

// ---------- reminders that outlive the countdown screen ----------
// (function declarations, not consts: init() runs before this part of the module is evaluated)
function savedReminder() { try { return JSON.parse(localStorage.getItem('lc.reminder') || 'null'); } catch { return null; } }
function rememberReminder(j) {
  try { localStorage.setItem('lc.reminder', JSON.stringify({ leave: j.deadline.leave, until: j.deadline.latestPhysical || j.deadline.leave, key: j.key, dest: S.dest, background: !!P.prefs().pushEnabled })); } catch { /* ignore */ }
}
/** Reminders are on for the plan on screen (you tapped Remind me for this destination). */
function remindersOn() {
  const r = savedReminder();
  return !!(r && S.dest && r.dest?.icsId === S.dest.icsId && r.until > now());
}
function clearReminders() {
  try { localStorage.removeItem('lc.reminder'); } catch { /* ignore */ }
  if (NATIVE) native.cancelReminders(); else push.clearSchedule().catch(() => {});
}
/** Home screen line while reminders for a journey are still to come: view it again or cancel. */
function renderPlanNote() {
  const n = $('#homeNote'); const r = savedReminder();
  const on = r && r.until > now() && P.prefs().reminders.length;
  if (!on) { if (n.querySelector('.plan-note')) n.innerHTML = ''; if (r && r.until <= now()) localStorage.removeItem('lc.reminder'); return; }
  if (n.querySelector('.offer')) return; // the one-time Home offer goes first
  n.innerHTML = `<div class="plan-note"><span>Reminders on: leave by <b>${fmtTime(r.leave)}</b> for ${esc(cleanName(r.dest?.name || 'home'))}.</span><span class="pn-b"><button class="link" type="button" id="pnCancel">Cancel</button><button class="link" type="button" id="pnView">View</button></span></div>`;
  n.querySelector('#pnCancel').onclick = () => { clearReminders(); S.journey = null; n.innerHTML = ''; banner('Reminders cancelled.', '', 2500); };
  n.querySelector('#pnView').onclick = () => {
    if (S.journey && S.journey.key === r.key && S.result) showJourney(S.journey);
    else if (r.dest) { setDest(r.dest); findLastTrain({ keepReminders: true }); }
  };
}
// In-app reminders keep firing while you're back on the home screen.
setInterval(() => {
  const j = S.journey; if (S.view !== 'home' || !j || S.cached) return;
  const pr = P.prefs();
  const fired = notify.checkReminders(now(), j.deadline.leave, pr.reminders, j.key, !!savedReminder(), !pr.pushEnabled && !NATIVE);
  if (fired) banner(fired, '', 6000);
  if (!document.hidden) renderPlanNote();
}, 15_000);

function setOrigin(o) {
  S.origin = o;
  $('#locText').textContent = o.label || 'Current location';
  $('#locSub').textContent = o.source === 'gps' ? `GPS · accurate to about ${metres(o.accuracyM)}` : 'Entered manually';
  if (!inCoverage(o)) banner('That location looks outside London. LastCall plans journeys on the TfL network only (zones 1–9).');
}

async function ensureOrigin() {
  if (S.origin && now() - (S.origin.at || 0) < 5 * 60_000) return S.origin;
  if (MOCK) { setOrigin({ lat: 51.5129, lon: -0.1243, label: 'Covent Garden (mock)', source: 'manual', at: now() }); return S.origin; }
  if (S.origin?.source === 'manual') return S.origin;
  loading('Finding your location');
  try {
    const p = await getPosition();
    p.label = 'Current location';
    try { const near = await tfl.nearbyStations(p.lat, p.lon, 600); if (near[0]) p.label = `Near ${cleanName(near[0].name)}`; } catch { /* label only */ }
    setOrigin(p); return p;
  } finally { loading(false); }
}

// ---------- leave time ----------
function whenLabel(at) {
  const day = isoDate(at) === isoDate(now()) ? '' : isoDate(at) === isoDate(now() + 24 * 3600_000) ? 'tomorrow ' : `${isoDate(at)} `;
  return `${day}${fmtTime(at)}`;
}
function renderWhen() {
  const set = !!S.leaveAt;
  $('#whenText').textContent = set ? `At ${whenLabel(S.leaveAt.at)}` : 'For the last train';
  $('#btnWhen').classList.toggle('chosen', set);
  $('#btnFind').textContent = set ? `Plan for ${fmtTime(S.leaveAt.at)}` : 'Find my last train';
}

function openWhenSheet() {
  const pad = (n) => String(n).padStart(2, '0');
  const round5 = (t) => Math.ceil(t / 300_000) * 300_000;
  const init = S.leaveAt?.at || round5(now() + 30 * 60_000);
  const ip = londonParts(init);
  let mode = S.leaveAt ? 'at' : 'last';
  openSheet('When are you leaving?', `
    <div role="radiogroup" aria-label="Leave time">
      <button class="when-opt" type="button" role="radio" data-mode="last"><span class="rad"></span><span><b>For the last train</b><small>Stay out as long as you can. LastCall counts down to the latest time you can leave.</small></span></button>
      <button class="when-opt" type="button" role="radio" data-mode="at"><span class="rad"></span><span><b>At a set time</b><small>Pick when you'll leave. LastCall finds the train that gets you home first from then.</small></span></button>
    </div>
    <div id="atBox">
      <input class="time-in" id="timeIn" type="time" step="300" value="${pad(ip.h)}:${pad(ip.mi)}" aria-label="Leave time">
      <div class="seg when-quick">${[[30, 'In 30 min'], [60, 'In 1 h'], [90, 'In 1½ h'], [120, 'In 2 h']].map(([m, l]) => `<button type="button" data-in="${m}">${l}</button>`).join('')}</div>
      <div class="when-hint" id="whenHint"></div>
    </div>
    <button class="primary" id="whenDone" type="button">Done</button>`, (b) => {
    const timeIn = b.querySelector('#timeIn');
    const parse = () => { const m = /^(\d{1,2}):(\d{2})/.exec(timeIn.value); return m ? { h: +m[1], mi: +m[2] } : null; };
    const refresh = () => {
      b.querySelectorAll('[data-mode]').forEach((x) => x.setAttribute('aria-checked', String(x.dataset.mode === mode)));
      b.querySelector('#atBox').hidden = mode !== 'at';
      const t = parse();
      b.querySelector('#whenHint').textContent = mode === 'at' && t ? `Leaving ${whenLabel(nextOccurrence(t.h, t.mi, now()))}` : '';
    };
    b.querySelectorAll('[data-mode]').forEach((x) => { x.onclick = () => { mode = x.dataset.mode; refresh(); if (mode === 'at') timeIn.focus(); }; });
    b.querySelectorAll('[data-in]').forEach((x) => { x.onclick = () => { const p = londonParts(round5(now() + +x.dataset.in * 60_000)); timeIn.value = `${pad(p.h)}:${pad(p.mi)}`; refresh(); }; });
    timeIn.oninput = refresh;
    b.querySelector('#whenDone').onclick = () => {
      const t = parse();
      S.leaveAt = mode === 'at' && t ? { ...t, at: nextOccurrence(t.h, t.mi, now()) } : null;
      renderWhen(); sheet.close();
    };
    refresh();
  });
}

// ---------- line status ----------
async function refreshStatus() {
  try { S.lineStatus = await fetchStatus(api); S.lineStatusError = null; if (!MOCK) P.cacheStatus(S.lineStatus); }
  catch (e) {
    S.lineStatusError = errorText(e);
    if (!S.lineStatus && !MOCK) { const c = P.cachedStatus(); if (c && Date.now() - c.at < 12 * 3600_000) S.lineStatus = { ...c, saved: true }; }
  }
  renderStatus();
  if (sheet.open && sheet.dataset.kind === 'status') renderStatusSheet();
}

function statusRow(l, { star = false, open = false } = {}) {
  const fav = P.prefs().favLines.includes(l.id);
  const starBtn = star ? `<button class="star" type="button" data-star="${l.id}" aria-pressed="${fav}" aria-label="${fav ? 'Remove' : 'Add'} ${esc(l.name)} ${fav ? 'from' : 'to'} favourites">${fav ? '★' : '☆'}</button>` : '<span></span>';
  const row = `<div class="st-row"><span class="bar" style="--lc:${lineColour(l.id)}"></span><span class="nm">${esc(l.name)}</span><span class="tx ${l.tone}">${esc(l.text)}</span>${starBtn}</div>`;
  if (!l.reasons.length || l.tone === 'ok') return `<li>${row}</li>`;
  return `<li><details class="st"${open ? ' open' : ''}><summary>${row}</summary><div class="reason">${l.reasons.map(esc).join('<br><br>')}</div></details></li>`;
}

const spokenLine = (n) => (/\b(line|DLR|Tram)$/i.test(n) ? n : `${n} line`);
// Short names keep three tiles across on small phones; the detail sheet shows the full name.
const SHORT_NAME = { 'hammersmith-city': 'Hammersmith', 'waterloo-city': 'Waterloo & City', elizabeth: 'Elizabeth' };
function statusTile(l) {
  return `<button class="tile ${l.tone}" type="button" data-line="${l.id}" aria-label="${esc(spokenLine(l.name))}: ${esc(l.text)}. Opens details."><span class="bar" style="--lc:${lineColour(l.id)}"></span><span class="nm">${esc(SHORT_NAME[l.id] || l.name)}</span><span class="st">${esc(l.text)}</span></button>`;
}

// Home screen line status, sized never to need scrolling: your lines as tiles (compact when there
// are many), then every other line with a problem once, as chips, worst first, all of them in a compact grid (up to 9; beyond that 8 plus "+N more").
const TONE_RANK = { alert: 0, warn: 1 };
function renderStatus() {
  const list = $('#statusList'); const meta = $('#statusMeta'); const other = $('#otherIssues');
  const st = S.lineStatus;
  const favs = P.prefs().favLines;
  $('#statusLabel').textContent = favs.length ? 'Your lines' : 'Line status';
  $('#statusWhen').textContent = '';
  if (!st) { list.innerHTML = `<div class="tile-empty">${esc(S.lineStatusError || 'Loading line status…')}</div>`; other.innerHTML = ''; meta.textContent = ''; return; }
  const notLive = st.saved || S.lineStatusError;
  $('#statusWhen').textContent = notLive ? `Saved ${fmtTime(st.at)} · not live` : fmtTime(st.at);
  $('#statusWhen').classList.toggle('stale', !!notLive);
  const allClosed = st.lines.every((l) => l.tone === 'muted');
  const bad = (l) => l.tone === 'warn' || l.tone === 'alert';
  const bySeverity = (x, y) => TONE_RANK[x.tone] - TONE_RANK[y.tone];
  let rest = st.lines.filter((l) => !favs.includes(l.id) && bad(l)).sort(bySeverity);
  if (favs.length) {
    const mine = st.lines.filter((l) => favs.includes(l.id));
    if (mine.length <= 4) list.innerHTML = mine.map(statusTile).join('');
    else {
      // Many favourites: tiles only for those with problems (up to 4); the rest fold into one line.
      const probs = mine.filter(bad).sort(bySeverity);
      const tiles = probs.slice(0, 4); rest = [...probs.slice(4), ...rest];
      const fine = mine.filter((l) => !tiles.includes(l) && !probs.includes(l));
      const names = fine.length > 2 ? `${fine.slice(0, 2).map((l) => l.name).join(', ')} and ${fine.length - 2} more` : fine.map((l) => l.name).join(' and ');
      const allMuted = fine.length && fine.every((l) => l.tone === 'muted');
      list.innerHTML = tiles.map(statusTile).join('') + (fine.length ? `<div class="tile-empty ${allMuted ? '' : 'ok'}">${esc(names)}: ${allMuted ? 'closed for the night' : 'good service'}</div>` : '');
    }
  } else {
    list.innerHTML = rest.length ? '' : `<div class="tile-empty ${allClosed ? '' : 'ok'}">${allClosed ? 'Services have finished for the night on most lines.' : 'Good service on all Tube, Elizabeth line, Overground, DLR and tram lines.'}</div>`;
  }
  const cap = innerHeight < 700 ? 6 : 9; // two rows on small phones such as the iPhone SE, three otherwise
  const shown = rest.length > cap ? rest.slice(0, cap - 1) : rest; const more = rest.length - shown.length;
  $('#viewHome').classList.toggle('busy', rest.length > 0);
  other.innerHTML = rest.length
    ? `<div class="mini-h">${favs.length ? 'Other lines with problems' : 'Lines with problems'}</div><div class="tiles issues">${shown.map(statusTile).join('')}${more ? `<button class="tile more" type="button" data-more>+${more} more</button>` : ''}</div>`
    : '';
  meta.textContent = favs.length
    ? (rest.length ? '' : allClosed ? 'Most lines have closed for the night.' : 'Good service on all other lines.')
    : 'Star lines in All lines to pin them here.';
  [list, other].forEach((box) => {
    box.querySelectorAll('[data-line]').forEach((b) => { b.onclick = () => openLineSheet(b.dataset.line); });
    box.querySelectorAll('[data-more]').forEach((b) => { b.onclick = openStatusSheet; });
  });
}

// One line in detail: every current status with TfL's full explanation, and when it applies.
function fmtPeriod(p) {
  const d = (t) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', weekday: 'short', day: 'numeric', month: 'short' }).format(t);
  const sameDay = d(p.from) === d(p.to);
  return sameDay ? `${d(p.from)}, ${fmtTime(p.from)}–${fmtTime(p.to)}` : `${d(p.from)} ${fmtTime(p.from)} to ${d(p.to)} ${fmtTime(p.to)}`;
}
function openLineSheet(id) {
  const l = S.lineStatus?.lines.find((x) => x.id === id); if (!l) { openStatusSheet(); return; }
  const fav = () => P.prefs().favLines.includes(id);
  const details = (l.details?.length ? l.details : [{ text: l.text, reason: l.reasons.join('\n\n'), tone: l.tone, periods: [] }]);
  const now_ = Date.now();
  const body = details.map((d) => {
    // Show the period that applies now or next; planned closures often list many dates.
    const ps = (d.periods || []).filter((p) => p.to > now_).sort((a, b) => a.from - b.from);
    const when = d.tone !== 'ok' && ps.length ? `<p class="ld-when">${ps[0].from <= now_ ? 'Now until' : 'From'} ${esc(ps[0].from <= now_ ? `${fmtTime(ps[0].to)}${new Date(ps[0].to).toDateString() !== new Date(now_).toDateString() ? `, ${new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', weekday: 'short', day: 'numeric', month: 'short' }).format(ps[0].to)}` : ''}` : fmtPeriod(ps[0]))}${ps.length > 1 ? ` · ${ps.length - 1} more period${ps.length > 2 ? 's' : ''}` : ''}</p>` : '';
    const reason = d.reason ? `<p class="ld-reason">${esc(d.reason)}</p>` : `<p class="ld-reason muted">${d.tone === 'ok' ? 'No disruption reported by TfL.' : d.tone === 'muted' ? 'TfL reports no service on this line at the moment.' : 'TfL has not published further details.'}</p>`;
    return `<div class="ld ${d.tone}"><div class="ld-st">${esc(d.text)}</div>${when}${reason}</div>`;
  }).join('');
  openSheet(l.name, `
    <div class="ld-head"><span class="bar" style="--lc:${lineColour(id)}"></span><span class="ld-src">${S.lineStatus.saved || S.lineStatusError ? `Saved ${fmtTime(S.lineStatus.at)}, not live` : `TfL status at ${fmtTime(S.lineStatus.at)}`}</span></div>
    ${body}
    <div class="ld-actions">
      <button class="secondary" type="button" id="ldStar">${fav() ? '★ In your lines' : '☆ Add to your lines'}</button>
      <button class="secondary" type="button" id="ldAll">All lines</button>
    </div>
    <p class="meta">Powered by TfL Open Data. Check tfl.gov.uk or station displays before travelling.</p>`, (b) => {
    b.querySelector('#ldStar').onclick = () => {
      const cur = P.prefs().favLines; P.setPref('favLines', fav() ? cur.filter((x) => x !== id) : [...cur, id]);
      b.querySelector('#ldStar').textContent = fav() ? '★ In your lines' : '☆ Add to your lines'; renderStatus();
    };
    b.querySelector('#ldAll').onclick = openStatusSheet;
  });
}

function openStatusSheet() {
  openSheet('Line status', '<div id="statusSheet"></div>', () => renderStatusSheet());
  sheet.dataset.kind = 'status';
  sheet.addEventListener('close', () => { delete sheet.dataset.kind; }, { once: true });
  refreshStatus();
}

function renderStatusSheet() {
  const box = $('#statusSheet'); if (!box) return;
  const st = S.lineStatus;
  if (!st) { box.innerHTML = `<p class="meta">${esc(S.lineStatusError || 'Loading…')}</p>`; return; }
  const byId = new Map(st.lines.map((l) => [l.id, l]));
  box.innerHTML = `<p class="meta">Star your lines to see them on the home screen. Tap a line with a problem for details. Updated ${fmtTime(st.at)}.</p>`
    + GROUPS.map(([g, ids]) => `<div class="status-group">${g}</div><ul class="status-list">${ids.map((id) => statusRow(byId.get(id), { star: true })).join('')}</ul>`).join('')
    + '<p class="meta" style="margin-top:14px">Powered by TfL Open Data.</p>';
  box.querySelectorAll('[data-star]').forEach((b) => {
    b.onclick = (e) => {
      e.preventDefault(); e.stopPropagation();
      const id = b.dataset.star; const cur = P.prefs().favLines;
      P.setPref('favLines', cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]);
      renderStatusSheet(); renderStatus();
    };
  });
}

// ---------- saved plans (poor or no signal) ----------
function showSaved(c, err = null) {
  S.dest = c.dest; setDest(c.dest); S.result = c.result; S.cached = true;
  if (c.origin && !S.origin) S.origin = { ...c.origin, source: 'manual', at: c.savedAt, fromSaved: true };
  if (c.leaveAt && c.leaveAt.at > now()) { S.leaveAt = c.leaveAt; renderWhen(); }
  showJourney(pickPrimary());
  const where = c.origin?.label && c.origin.label !== 'Current location' ? ` from ${c.origin.label}` : '';
  banner(`${err ? 'No connection right now. ' : 'You’re offline. '}Showing the plan saved at ${fmtTime(c.savedAt)}${where}. It isn’t live, so check station displays. LastCall will update it when you’re back online.`);
}
// Retry a saved plan as soon as the connection returns, and every minute while it's on screen.
async function retrySaved() {
  if (!S.cached || !S.dest || S.retrying || !navigator.onLine || S.view === 'home') return;
  S.retrying = true;
  try {
    // The saved plan's location may be out of date: use where you are now if location is allowed.
    if (S.origin?.fromSaved && !MOCK && (await permissionState()) === 'granted') { const old = S.origin; S.origin = null; try { await ensureOrigin(); } catch { S.origin = old; } }
    await plan({ reason: null });
    if (!S.cached) banner('Back online. Your plan is live again.', '', 4000);
  } finally { S.retrying = false; }
}
window.addEventListener('online', retrySaved);
setInterval(() => { if (!document.hidden) retrySaved(); }, 60_000);

// ---------- planning ----------
async function findLastTrain({ keepReminders = false } = {}) {
  if (!S.dest) { $('#homeNote').textContent = 'Choose a destination station first.'; return; }
  try { await ensureOrigin(); }
  catch (e) { $('#homeNote').textContent = e.message; openLocationSheet(); return; }
  P.addRecent(S.dest); S.chosenKey = null; S.nextTrain = false; S.lastPlan = null;
  if (!keepReminders) clearReminders(); // a new plan starts with no reminders until you tap Remind me
  if (S.leaveAt) { S.leaveAt.at = nextOccurrence(S.leaveAt.h, S.leaveAt.mi, now()); renderWhen(); }
  await plan({ initial: true });
}

async function plan({ initial = false, reason = null } = {}) {
  const prev = S.journey;
  S.lastReplan = now();
  if (initial) loading('Checking services');
  try {
    // Home can be several stations: plan to each and keep the best (see pickHome).
    const targets = homeTargets(S.dest);
    const outs = await Promise.all(targets.map((h) => planOne(h.station, initial).then((o) => ({ ...o, doorMin: h.doorMin }), (e) => ({ error: e, dest: h.station, doorMin: h.doorMin }))));
    const ok = outs.filter((o) => !o.error);
    if (!ok.length) throw outs[0].error;
    const best = targets.length > 1 ? pickHome(ok) : ok[0];
    let { result } = best; const { tooLate } = best;
    if (targets.length > 1) { S.dest = best.dest; $('#destInput').value = cleanName(best.dest.name); result = { ...result, notes: [...(result.notes || []), ...homeNotes(best, outs)] }; }
    else if (best.doorMin && (result.kind === 'last' || result.kind === 'at')) result = { ...result, notes: [...(result.notes || []), ...homeNotes(best, [])] };
    S.result = result; S.cached = false; S.statusAt = Date.now();
    if (result.kind === 'last' || result.kind === 'at') {
      const j = pickPrimary();
      if (!MOCK && !S.nextTrain) P.cacheResult({ dest: S.dest, leaveAt: S.leaveAt, origin: S.origin && { lat: S.origin.lat, lon: S.origin.lon, label: S.origin.label }, result: { ...result, candidates: result.candidates.slice(0, 6) } });
      let msg = !initial && prev ? explainChange(prev, j, reason, result.candidates) : null;
      if (tooLate) msg = `No train gets you home if you leave at ${fmtTime(tooLate.at)}${tooLate.blocked ? ' (lines on the route are closed or suspended)' : ''}. Here's your last train instead: leave by ${fmtTime(j.deadline.leave)}.`;
      showJourney(j, msg);
      if (msg) notify.show(msg);
    } else if (result.kind === 'overnight') showOvernight(result);
    else showMissed(result, prev, tooLate);
  } catch (e) {
    const noSignal = ['offline', 'network', 'timeout'].includes(e?.kind);
    const saved = noSignal && P.cachedResult(S.dest?.icsId, now());
    if (initial && saved) showSaved(saved, e);
    else if (initial) { showView('home'); $('#homeNote').textContent = errorText(e) + (noSignal ? ' No saved plan for this destination can still be used.' : ''); }
    else banner(`Could not refresh: ${errorText(e)} Showing the last verified journey.`);
  } finally { loading(false); updateDataStatus(); }
}

// The stations to plan to: all your home stations when the destination is one of them.
function homeTargets(dest) {
  const hs = plus.hasPlus() ? P.homes() : P.homes().slice(0, 1); // more than one home is a Plus feature in the app
  if (hs.length > 1 && hs.some((h) => h.station.icsId === dest.icsId)) return hs;
  return [{ station: dest, doorMin: hs.find((h) => h.station.icsId === dest.icsId)?.doorMin || 0 }];
}
async function planOne(dest, initial) {
  const args = { origin: S.origin, dest, prefs: P.effectivePrefs(dest), now: now(), api, onProgress: (t) => initial && loading(t) };
  let result; let tooLate = null;
  if (S.nextTrain) result = await planAtTime({ ...args, at: now() }); // "I'm leaving now", well before the last train
  else if (S.leaveAt) {
    result = await planAtTime({ ...args, at: Math.max(S.leaveAt.at, now()) });
    if (result.kind === 'tooLate') { tooLate = result; result = await planLastJourney(args); }
  } else result = await planLastJourney(args);
  return { dest, result, tooLate };
}
const doorAt = (o) => o.result.primary.arrival + (o.doorMin || 0) * MIN_MS;
/**
 * Best home station. Trains all night beats a deadline; then for a set leave time, the earliest
 * arrival at your door; for the last train, the latest leave time (within 5 min, the earlier door arrival).
 */
function pickHome(outs) {
  const night = outs.find((o) => o.result.kind === 'overnight'); if (night) return night;
  const at = outs.filter((o) => o.result.kind === 'at');
  if (at.length) return at.sort((a, b) => doorAt(a) - doorAt(b))[0];
  const last = outs.filter((o) => o.result.kind === 'last');
  if (last.length) {
    return last.sort((a, b) => {
      const d = b.result.primary.deadline.leave - a.result.primary.deadline.leave;
      return Math.abs(d) <= 5 * MIN_MS ? doorAt(a) - doorAt(b) : d;
    })[0];
  }
  return outs[0];
}
function homeNotes(best, outs) {
  const name = (d) => cleanName(d.name); const notes = [];
  const j = best.result.primary;
  if (j && best.doorMin) notes.push(`Home about ${fmtTime(doorAt(best))} (${best.doorMin} min walk from ${name(best.dest)}).`);
  for (const o of outs) {
    if (o === best || o.dest.icsId === best.dest.icsId) continue;
    const r = o.result; const oj = r?.primary;
    if (o.error) notes.push(`${name(o.dest)}: couldn't check right now.`);
    else if (r.kind === 'overnight') notes.push(`${name(o.dest)}: trains run all night.`);
    else if (oj && (r.kind === 'last' || r.kind === 'at')) notes.push(`${name(o.dest)}: ${r.kind === 'at' ? 'leave at' : 'leave by'} ${fmtTime(oj.deadline.leave)}${o.doorMin ? `, home about ${fmtTime(doorAt(o))}` : `, arrive ${fmtTime(oj.arrival)}`}.`);
    else notes.push(`${name(o.dest)}: no train tonight from here.`);
  }
  if (outs.length > 1) notes.unshift(`Best of your home stations tonight: ${name(best.dest)}.`);
  return notes.length ? [notes.join(' ')] : [];
}

function pickPrimary() {
  const c = S.result.candidates || [];
  return (S.chosenKey && c.find((j) => j.key === S.chosenKey)) || S.result.primary;
}

function errorText(e) {
  if (e?.kind === 'rate') return 'TfL’s rate limit has been reached. Wait a minute and try again.';
  if (e?.kind === 'offline') return 'You appear to be offline. Check your internet connection.';
  if (e?.kind === 'timeout') return 'TfL’s journey planner is responding slowly right now. Please try again.';
  if (e?.kind === 'network') return 'Could not reach the transport data service. Check your connection and try again.';
  return `Transport data is unavailable (${e?.message || 'unknown error'}).`;
}

// ---------- journey screen ----------
function bindJourney() {
  // The in-app back button and the phone's back button/gesture share one history, so Android's
  // back button steps back through LastCall's screens instead of closing the app.
  $('#btnBackTop').onclick = () => { if (history.state?.lc) history.back(); else navBack(); };
  window.addEventListener('popstate', () => {
    if (sheet.open) { sheet.close(); history.pushState({ lc: S.view }, ''); return; } // back closes the sheet first
    if (S.view !== 'home') navBack();
  });
  $('#btnGo').onclick = leaveNow;
  $('#awake').onclick = () => { S.wantAwake = !S.wake; keepAwake(S.wantAwake); };
  $('#goRefresh').onclick = () => { fetchLive(); plan({ reason: null }); };
  $('#btnRefresh').onclick = () => plan({ initial: false, reason: null }).then(() => banner('Journey refreshed.', '', 2500));
  $('#btnAlts').onclick = openAlternatives;
  $('#btnRemind').onclick = () => (remindersOn() ? openReminders() : remindMe());
  $('#btnShare').onclick = async () => {
    const r = await share(shareText(S.journey, cleanName(S.dest.name)));
    if (r === 'copied') banner('Plan copied to clipboard.', '', 2500); else if (r === 'failed') banner('Sharing is not available in this browser.');
  };
}

function showJourney(j, changeMsg) {
  const d = deadlineFor(j, P.effectivePrefs(S.dest));
  // Chosen-time plans count down to the chosen time; buffer changes still move the latest safe leave.
  S.journey = { ...j, deadline: j.deadline?.latestLeave != null ? atDeadline(d, j.deadline.leave) : d };
  showView(S.going ? 'go' : 'journey');
  if (remindersOn() && !S.cached) { rememberReminder(S.journey); syncPush(); }
  renderRemind();
  if (S.going) { $('#goChange').hidden = !changeMsg; $('#goChange').textContent = changeMsg || ''; S.goLive = null; fetchLive(); }
  $('#strip').innerHTML = stripHtml(S.journey);
  $('#summary').innerHTML = factsHtml(S.journey);
  $('#timeline').innerHTML = timelineHtml(S.journey, S.dest.name);
  $('#tlCount').textContent = `${$('#timeline').children.length} steps`;
  const notes = (S.result.notes || []).map((t) => ({ kind: 'note', text: t }));
  if (!S.journey.stepFreeKnown && P.effectivePrefs(S.dest).stepFree) notes.push({ kind: 'note', text: 'Step-free access could not be confirmed for every leg from TfL data. Check before travelling.' });
  if (S.journey.accessWalkApprox) notes.push({ kind: 'note', text: 'Walking time is an approximate estimate (no walking route available). Consider a larger safety buffer.' });
  $('#warnings').innerHTML = warningsHtml(S.journey, notes);
  $('#change').hidden = !changeMsg; $('#change').textContent = changeMsg || '';
  renderMeta();
  stopActive();
  S.stopCountdown = startCountdown(tick);
  if (!S.cached && !MOCK) S.stopMonitor = startMonitor({ getJourney: () => S.journey, replan: (reason) => plan({ reason }), onStatus: (s) => { if (s.ok) S.statusAt = s.at; renderMeta(); updateDataStatus(); } });
}

function renderMeta() {
  const r = S.result; const sn = r.serviceNight; const j = S.journey;
  const ctx = [sn.bankHoliday && `${sn.bankHoliday} timetable`, sn.isFriOrSatNight && 'Friday/Saturday night — Night Tube runs on some lines'].filter(Boolean).join(' · ');
  const live = j.live.firstConfirmed ? `First train confirmed in live departures at ${fmtTime(j.live.checkedAt)}.` : 'Times are from the TfL timetable; live confirmation appears about 30 minutes before departure where TfL provides predictions.';
  $('#meta').innerHTML = `${S.cached ? `<strong>Saved plan from ${fmtTime(r.searchedAt)}, not live.</strong> ` : ''}Last verified ${fmtTime(r.searchedAt)}${S.statusAt ? ` · line status ${fmtTime(S.statusAt)}` : ''}. ${esc(live)} ${ctx ? esc(ctx) + '.' : ''} Connections are not guaranteed.`;
}

function tick(t) {
  const j = S.journey; if (!j) return;
  const st = statusAt(now(), j.deadline);
  const hero = $('#hero'); hero.dataset.tone = st.tone;
  const atMode = j.deadline.latestLeave != null;
  const big = (ms) => { const f = fmtLeft(ms); $('#count').dataset.len = f.num.length > 6 ? 'long' : f.num.length > 4 ? 'mid' : ''; return `${esc(f.num)}${f.unit ? `<small>${f.unit}</small>` : ''}`; };
  let frac;
  if (st.id === 'atRisk') {
    $('#heroLabel').textContent = 'Spare to still make it';
    $('#count').innerHTML = big(st.physicalMarginMs);
    $('#leaveBy').textContent = `Leave time ${fmtTime(j.deadline.leave)} has passed`;
    frac = st.physicalMarginMs / Math.max(MIN_MS, (j.deadline.latestPhysical - j.deadline.leave));
  } else if (st.id === 'gone') {
    $('#heroLabel').textContent = 'Journey no longer possible';
    $('#count').textContent = '—';
    $('#leaveBy').textContent = 'Searching for alternatives…';
    frac = 0;
    if (now() - S.lastReplan > 60_000 && !S.cached) plan({ reason: 'You can no longer reach your planned train in time.' });
  } else if (st.left > HOUR_MS) {
    // More than an hour away: the time you need to leave matters more than a long countdown.
    $('#heroLabel').textContent = atMode ? 'Leave at' : 'Leave by';
    $('#count').dataset.len = ''; $('#count').textContent = fmtTime(j.deadline.leave);
    $('#leaveBy').textContent = `in ${fmtLeft(st.left).text}`;
  } else {
    $('#heroLabel').textContent = st.left > 0 ? 'Leave in' : 'Leave';
    if (st.left > 0) $('#count').innerHTML = big(st.left); else $('#count').textContent = 'Now';
    $('#leaveBy').textContent = `${atMode ? 'at' : 'by'} ${fmtTime(j.deadline.leave)}`;
    frac = st.left / (60 * MIN_MS); // the ring starts emptying in the final hour
  }
  $('#ringFg').style.strokeDashoffset = String(100 - Math.round(Math.min(1, Math.max(0, frac)) * 100));
  const p = j.deadline.parts; const extra = p.buffer + p.event;
  const slackMin = atMode ? Math.floor((j.deadline.latestLeave - j.deadline.leave) / MIN_MS) : 0;
  const sub = st.id === 'gone' ? ''
    : slackMin >= 2 ? `To keep your ${p.buffer} min buffer for this train, leave by ${fmtTime(j.deadline.latestLeave)} at the latest.`
      : extra ? `Includes ${p.buffer} min safety buffer${p.event ? ` and ${p.event} min event allowance` : ''}.` : '';
  $('#statusMsg').innerHTML = `<b>${esc(st.msg)}</b>${sub ? `<br>${esc(sub)}` : ''}`;
  // Screen readers get one sentence, at minute precision, instead of a number changing every second.
  const said = st.id === 'gone' ? 'Journey no longer possible. Searching for alternatives.'
    : st.id === 'atRisk' ? `Leave time ${fmtTime(j.deadline.leave)} has passed. ${spoken(st.physicalMarginMs)} spare to still make it.`
      : st.left > 0 ? `Leave in ${spoken(st.left)}, ${atMode ? 'at' : 'by'} ${fmtTime(j.deadline.leave)}.` : `Leave now, ${atMode ? 'at' : 'by'} ${fmtTime(j.deadline.leave)}.`;
  if ($('#ringSay').textContent !== said) $('#ringSay').textContent = said;
  updateLeaveNow(st, j);
  renderRemind(st);
  const pr = P.prefs();
  const fired = notify.checkReminders(now(), j.deadline.leave, pr.reminders, j.key, remindersOn(), !pr.pushEnabled && !NATIVE);
  if (fired) banner(fired, '', 6000);
  if (S.cached || (S.statusAt && Date.now() - Math.max(S.statusAt, S.result.searchedAt) > CONFIG.staleAfterMs)) updateDataStatus();
}

// ---------- background alerts ----------
function syncPush() {
  const j = S.journey; const pr = P.prefs();
  if (!j || S.cached || !remindersOn()) return;
  if (NATIVE) { // the iOS app schedules them on the phone
    native.scheduleReminders({ leave: j.deadline.leave, reminders: pr.reminders, station: cleanName(j.departureStation.name) })
      .then((r) => { S.pushError = r === 'ok' ? null : 'Notifications are off for LastCall. Turn them on in Settings → LastCall → Notifications.'; });
    return;
  }
  if (!pr.pushEnabled || MOCK) return;
  push.syncSchedule({
    leave: j.deadline.leave, reminders: pr.reminders, station: cleanName(j.departureStation.name),
    destination: cleanName(S.dest.name), lines: j.lines.filter((id) => !/^N?\d/.test(id)),
  }).then((ok) => { S.pushError = ok ? null : 'Background alerts are off on this device.'; })
    .catch((e) => { S.pushError = e.message; });
}

function navBack() {
  if (S.view === 'go') {
    endGo();
    if (S.nextTrain && S.lastPlan) { // back from "next train" mode: show the last-train plan again
      const lp = S.lastPlan; S.nextTrain = false; S.lastPlan = null;
      S.result = lp.result; S.chosenKey = lp.chosenKey; showJourney(lp.journey); return;
    }
    showView('journey'); return;
  }
  // Reminders stay scheduled until you plan a new journey (or cancel them from the home screen).
  endGo(); stopActive(); showView('home');
}

// ---------- on the way ----------
const PREDICTABLE = new Set(['tube', 'dlr', 'overground', 'elizabeth-line', 'tram']);
function startGo() {
  S.going = true; S.goLive = null; S.goStart = now(); $('#goChange').hidden = true; renderGoLast();
  showView('go');
  const st = S.journey.departureStation; const isApple = /iPhone|iPad|Macintosh/.test(navigator.userAgent);
  const dest = Number.isFinite(st.lat) ? `${st.lat},${st.lon}` : encodeURIComponent(`${cleanName(st.name)} station, London`);
  $('#goMaps').href = isApple ? `https://maps.apple.com/?daddr=${dest}&dirflg=w` : `https://www.google.com/maps/dir/?api=1&destination=${dest}&travelmode=walking`;
  fetchLive();
  const liveTimer = setInterval(() => { if (!document.hidden) fetchLive(); }, 30_000);
  const stopTick = startCountdown(goTick);
  S.stopGo = () => { clearInterval(liveTimer); stopTick(); };
  if (S.wantAwake) keepAwake(true);
}
// ---------- Remind me / I'm leaving now ----------
const HOUR_MS = 60 * 60_000;
const NEXT_TRAIN_MS = 10 * 60_000; // leaving more than this before your leave-by time: take the next train
const REMIND_MIN_MS = 5 * 60_000; // too close to the leave time for reminders to help
function renderRemind(st) {
  const j = S.journey; if (!j) return;
  const on = remindersOn(); const b = $('#btnRemind');
  const left = j.deadline.leave - now();
  b.hidden = !on && (left < REMIND_MIN_MS || S.cached);
  b.setAttribute('aria-pressed', String(on));
  const tx = on ? '<span class="lg">Reminders on</span><span class="sm">On</span>' : 'Remind me';
  if ($('#remindTx').innerHTML !== tx) $('#remindTx').innerHTML = tx;
  b.setAttribute('aria-label', on ? 'Reminders on. Change or turn off reminders.' : `Remind me before ${fmtTime(j.deadline.leave)}`);
}
async function remindMe() {
  const j = S.journey; if (!j) return;
  if (!plus.hasPlus()) { openPlusSheet('reminders', () => remindMe()); return; }
  let pr = P.prefs();
  if (!pr.reminders.length) P.setPref('reminders', [15, 5, 0]);
  rememberReminder(j); renderRemind();
  // Background alerts if this device can have them; otherwise system notifications while open.
  const sup = push.pushSupport();
  if (NATIVE) {
    if (!pr.notifications) P.setPref('notifications', true);
    const res = await native.scheduleReminders({ leave: j.deadline.leave, reminders: P.prefs().reminders, station: cleanName(j.departureStation.name) });
    banner(res === 'ok' ? 'Reminders on. They arrive even if LastCall is closed.' : 'Reminders are on in the app, but notifications are off. Turn them on in Settings → LastCall → Notifications.', '', 5000);
    return;
  }
  if (!MOCK && !pr.pushEnabled && pr.pushAuto !== false && sup.available && !sup.needsInstall && sup.permission !== 'denied') {
    try { await push.enablePush(); P.setPref('pushEnabled', true); } catch { if (push.pushSupport().permission === 'denied') P.setPref('pushAuto', false); }
  } else if (!pr.pushEnabled && typeof Notification !== 'undefined' && Notification.permission === 'default') {
    await notify.requestPermission().catch(() => {});
  }
  if (!pr.notifications) P.setPref('notifications', true);
  syncPush();
  pr = P.prefs();
  const times = [...pr.reminders].sort((a, b) => b - a).map((m) => (m ? `${m}` : '')).filter(Boolean);
  const when = `${times.length ? `${times.join(' and ')} min before, ` : ''}${pr.reminders.includes(0) ? `and at ${fmtTime(j.deadline.leave)}` : `leave by ${fmtTime(j.deadline.leave)}`}`;
  const bg = pr.pushEnabled ? '' : push.pushSupport().needsInstall ? ' Add LastCall to your Home Screen to get them with the app closed.' : ' Keep LastCall open to get them.';
  banner(`Reminders on: ${when}.${bg}`, '', 5000);
}
/** "I'm leaving now": close to your leave time, follow this plan; well before it, catch the next train. */
async function leaveNow() {
  const j = S.journey; if (!j) return;
  clearReminders(); renderRemind();
  if (j.deadline.leave - now() <= NEXT_TRAIN_MS || S.cached) { startGo(); return; }
  const last = { result: S.result, journey: j, chosenKey: S.chosenKey };
  loading('Finding the next train');
  S.nextTrain = true;
  try {
    const o = await planOne(S.dest, false);
    if (o.result.kind !== 'at' || !o.result.primary) throw new Error('none');
    S.lastPlan = last; S.result = o.result; S.chosenKey = null;
    showJourney(o.result.primary);
  } catch {
    S.nextTrain = false; banner('Couldn’t find an earlier train just now. Showing your planned train.', '', 4000);
  } finally { loading(false); }
  startGo();
}
function renderGoLast() {
  const lp = S.nextTrain && S.lastPlan?.journey; const el = $('#goLast');
  el.hidden = !lp;
  if (lp) el.innerHTML = `Plans change? The last train home is still at <b>${fmtTime(lp.firstDep)}</b> (leave by ${fmtTime(lp.deadline.leave)}).`;
}

function endGo() { S.going = false; S.stopGo?.(); S.stopGo = null; keepAwake(false); }

// ---------- keep the screen on in Go mode (Screen Wake Lock: iOS 16.4+, Android Chrome) ----------
async function keepAwake(on) {
  if (!('wakeLock' in navigator)) { renderAwake(); return; }
  if (on && !S.wake) {
    try { S.wake = await navigator.wakeLock.request('screen'); S.wake.addEventListener('release', () => { S.wake = null; renderAwake(); }); } catch { S.wake = null; }
    if (!S.going) { S.wake?.release(); S.wake = null; } // Go mode ended while the request was pending
  } else if (!on && S.wake) { const w = S.wake; S.wake = null; await w.release().catch(() => {}); }
  renderAwake();
}
function renderAwake() {
  const b = $('#awake'); const show = S.view === 'go' && 'wakeLock' in navigator;
  b.hidden = !show; if (!show) return;
  const on = !!S.wake; b.setAttribute('aria-pressed', String(on)); b.classList.toggle('off', !on);
  b.textContent = on ? 'Screen stays on' : 'Screen can sleep';
}
// The system releases the lock when the app is hidden; take it back on return.
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.going && S.wantAwake && !S.wake) keepAwake(true); });

// ---------- full-screen "Leave now": the last 5 minutes before the leave-by time ----------
const LEAVE_NOW_MS = 5 * MIN_MS;
function updateLeaveNow(st, j) {
  const box = $('#leaveNow');
  const left = j.deadline.leave - now();
  const phase = st.id === 'gone' || S.nextTrain || !['journey', 'go'].includes(S.view) ? null : st.id === 'atRisk' ? 'risk' : left <= LEAVE_NOW_MS ? 'warn' : null;
  const key = `${j.key}|${j.deadline.leave}|${phase}`;
  if (!phase || S.lnDismissed?.has(key)) { if (!box.hidden) hideLeaveNow(); return; }
  box.dataset.tone = phase;
  $('#lnK').textContent = phase === 'risk' ? 'Leave-by time has passed' : 'Time to go';
  const cd = phase === 'risk' ? `<b>${mss(st.physicalMarginMs)}</b><small>left to still make your train</small>` : `<b>${mss(left)}</b><small>until you must be walking</small>`;
  if ($('#lnCd').innerHTML !== cd) $('#lnCd').innerHTML = cd;
  const leg = j.firstLeg; const trainAt = S.goLive?.matchedPlanned?.at || leg.dep;
  const plat = S.goLive?.platform || leg.from.platform || ''; const platNum = (/(\d+[A-Z]?)\s*$/i.exec(plat) || [])[1];
  const card = `<div class="ln-row"><div><small>Train</small><b>${lpill(leg)} ${fmtTime(trainAt)}</b></div>${platNum ? `<div class="r"><small>Platform</small><b>${esc(platNum)}</b></div>` : ''}</div>
    <div class="ln-row">${leg.direction ? `<div><small>Towards</small><b class="sm">${esc(cleanName(leg.direction))}</b></div>` : '<div></div>'}<div class="r"><small>Walk</small><b class="sm">${Math.round(j.accessWalkMin)} min</b></div></div>`;
  if ($('#lnCard').dataset.h !== card) { $('#lnCard').innerHTML = card; $('#lnCard').dataset.h = card; }
  $('#lnWalk').innerHTML = `Head to <b>${esc(cleanName(j.departureStation.name))}</b>. About ${Math.round(j.accessWalkMin)} min${j.stationAccessMin ? `, including ${j.stationAccessMin} min inside the station` : ''}.`;
  if (box.hidden) {
    box.hidden = false; box.dataset.key = key; document.documentElement.classList.add('ln-open');
    $('#lnH').focus({ preventScroll: true });
    $('#lnSteps').onclick = () => dismissLeaveNow(false);
    $('#lnGo').onclick = () => dismissLeaveNow(true);
  }
}
function dismissLeaveNow(go) {
  (S.lnDismissed ||= new Set()).add($('#leaveNow').dataset.key);
  hideLeaveNow();
  if (go && !S.going) { clearReminders(); renderRemind(); startGo(); }
}
function hideLeaveNow() { $('#leaveNow').hidden = true; document.documentElement.classList.remove('ln-open'); }
async function fetchLive() {
  const j = S.journey; if (!j) return;
  if (!PREDICTABLE.has(j.firstLeg.mode) || !j.firstLeg.from.id) { S.goLive = { unsupported: true }; goTick(); return; }
  try {
    const preds = await api.arrivals(j.firstLeg.from.id);
    S.goLive = { ...relevantArrivals(j, preds, now()), at: Date.now() };
  } catch (e) { S.goLive = { error: errorText(e) }; }
  goTick();
}
function goTick() {
  if (!S.going || !S.journey) return;
  const g = goHtml(S.journey, now(), S.goLive, S.goStart || now());
  $('#goHero').dataset.tone = g.tone;
  $('#goCount').dataset.len = g.num.length > 6 ? 'long' : ''; $('#goCount').innerHTML = `${esc(g.num)}${g.unit ? `<small>${g.unit}</small>` : ''}`; $('#goAdvice').textContent = g.advice;
  const leg = S.journey.firstLeg; const trainAt = S.goLive?.matchedPlanned?.at || leg.dep;
  const goSaid = trainAt > now() ? `Your train leaves in ${spoken(trainAt - now())}.` : 'Your train has left.';
  if ($('#goSay').textContent !== goSaid) $('#goSay').textContent = goSaid;
  const plat = S.goLive?.platform || leg.from.platform || ''; const platNum = (/(\d+[A-Z]?)\s*$/i.exec(plat) || [])[1];
  const nextSaid = (`${S.goLive?.matchedPlanned ? 'Your train' : 'Planned train'}: ${leg.lineName || 'train'}${/line$/i.test(leg.lineName || '') ? '' : ' line'} at ${fmtTime(trainAt)}${platNum ? `, platform ${platNum}` : ''}${leg.direction ? `, towards ${cleanName(leg.direction)}` : ''}.`);
  $('#goBar').style.width = `${Math.round(g.progress * 100)}%`; $('#goFrom').textContent = g.fromLabel; $('#goTo').textContent = g.toLabel;
  if ($('#goNext').dataset.h !== g.next) { $('#goNext').innerHTML = `<p class="sr-only" id="goNextSay"></p><div class="contents" aria-hidden="true">${g.next}</div>`; $('#goNext').dataset.h = g.next; }
  if ($('#goNextSay').textContent !== nextSaid) $('#goNextSay').textContent = nextSaid;
  const stepsHtml = g.steps; const ol = $('#goSteps');
  if (ol.dataset.h !== stepsHtml) { const open = ol.querySelector('details')?.open; ol.innerHTML = stepsHtml; ol.dataset.h = stepsHtml; if (open) ol.querySelector('details')?.setAttribute('open', ''); }
  const box = $('#goTrains'); box.style.setProperty('--lcl', lineColour(S.journey.firstLeg.lineId, S.journey.firstLeg.mode));
  if (box.dataset.h !== g.trains) { box.innerHTML = g.trains; box.dataset.h = g.trains; }
}

function stopActive() { S.stopCountdown?.(); S.stopMonitor?.(); S.stopCountdown = S.stopMonitor = null; }

// ---------- overnight & missed ----------
function showOvernight(r) {
  stopActive(); clearReminders(); S.journey = null; showView('other');
  $('#otherTitle').textContent = 'Overnight services are running';
  $('#otherSub').textContent = r.fast
    ? 'Trains run through the night on your route, so you won’t be stranded. But your quicker route stops soon, and the all-night route takes longer.'
    : 'Trains continue through the night on your route, so there is no last-train deadline right now. These are the next suitable journeys. Night services usually run less often.';
  const list = r.next.map((j) => nightOptionHtml(j, now())).join('') || '<p class="hero-sub">No journeys found in the next two hours.</p>';
  const fastOk = r.fast && plus.hasPlus();
  const teaser = r.fast && !fastOk ? `<div class="alt plus-teaser"><h3>A quicker route ends soon</h3><p>LastCall found a faster way home that stops for the night. LastCall Plus shows when to leave to catch it.</p><button class="secondary" type="button" id="fastPlus">See it with Plus · 7 days free</button></div>` : '';
  $('#otherList').innerHTML = (fastOk ? fastRouteHtml(r.fast) + '<div class="label">All-night journeys</div>' : teaser) + list;
  const fp = $('#fastPlus'); if (fp) fp.onclick = () => openPlusSheet('fast', () => showOvernight(r));
  const btn = $('#fastGo');
  if (btn) btn.onclick = () => {
    // Count down to the quicker route, like a last train, and say what's left if it's missed.
    const f = r.fast;
    S.result = { kind: 'last', serviceNight: r.serviceNight, primary: f.journey, alternatives: f.alternatives, candidates: f.candidates, searchedAt: r.searchedAt,
      notes: [...(r.notes || []), `Miss it and you can still get home all night${f.nightLines.length ? ` on the ${listLines(f.nightLines)}` : ''}, about ${f.nightMin} min door to door (${f.extraMin} min longer).`] };
    S.chosenKey = null; showJourney(f.journey);
  };
  $('#otherExtra').innerHTML = `<p class="meta">Checked ${fmtTime(r.searchedAt)} using the TfL Journey Planner.</p>`;
}

async function showMissed(r, prev, tooLate = null) {
  stopActive(); clearReminders(); S.journey = null; showView('other');
  $('#otherTitle').textContent = prev ? 'This journey is no longer available' : 'No more trains tonight';
  if (tooLate) banner(`No train gets you home if you leave at ${fmtTime(tooLate.at)}, and the last train has already gone.`);
  const xmas = r.serviceNight.serviceDate.endsWith('-12-25');
  $('#otherSub').textContent = xmas
    ? 'TfL does not run Underground, Overground, Elizabeth line, DLR, tram or most rail services on Christmas Day. Check for limited bus services below.'
    : `No rail journey to ${cleanName(S.dest.name)} can still be completed tonight from here with your settings (${P.effectivePrefs(S.dest).bufferMin} min buffer, up to ${P.prefs().maxWalkMin} min walk to a station).`;
  $('#otherList').innerHTML = '<p class="hero-sub">Looking for night buses and mixed routes…</p>';
  $('#otherExtra').innerHTML = '<div id="firstTrain"></div>' + taxiHtml();
  planFirstTrain({ origin: S.origin, dest: S.dest, prefs: P.effectivePrefs(S.dest), now: now(), api })
    .then((j) => { const box = $('#firstTrain'); if (box) box.innerHTML = j ? firstTrainHtml(j) : ''; })
    .catch(() => {});
  try {
    const opts = await planNightOptions({ origin: S.origin, dest: S.dest, prefs: P.effectivePrefs(S.dest), now: now(), api });
    $('#otherList').innerHTML = opts.length ? `<div class="label">Verified by TfL Journey Planner</div>${opts.map((j) => nightOptionHtml(j, now())).join('')}` : '<p class="hero-sub">TfL found no bus or rail journeys right now.</p>';
  } catch (e) { $('#otherList').innerHTML = `<p class="hero-sub">${esc(errorText(e))}</p>`; }
}

const listLines = (ls) => { const n = ls.map((x) => (/\b(line|DLR|Tram)$/i.test(x) ? x : `${x} line`)); return n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n.at(-1)}` : n[0]; };
function fastRouteHtml(f) {
  const j = f.journey; const left = j.deadline.leave - now();
  const when = left > MIN_MS ? `Leave by ${fmtTime(j.deadline.leave)}` : 'Leave now';
  const transit = j.legs.filter((l) => !l.isWalk);
  return `<div class="alt fast-route" role="note"><h3>Your quicker route ends soon</h3>
    <div class="big">${when}</div>
    <p>${transit.map((l) => `<span class="line-tag" style="--lc:${lineColour(l.lineId, l.mode)}">${esc(l.lineName)}</span>`).join(' → ')}</p>
    <p>For the ${fmtTime(j.firstDep)} from ${esc(cleanName(j.departureStation.name))}: about <b>${f.fastMin} min</b> door to door${left > MIN_MS ? ` (leave in ${esc(spoken(left))})` : ''}.</p>
    <p>After that you can still get home all night${f.nightLines.length ? ` on the ${esc(listLines(f.nightLines))}` : ''}, but it takes about <b>${f.nightMin} min</b>, ${f.extraMin} min longer.</p>
    <button class="primary" id="fastGo" type="button">Count down to the quicker route</button></div>`;
}

function firstTrainHtml(j) {
  const transit = j.legs.filter((l) => !l.isWalk);
  return `<div class="alt first"><h3>First train in the morning</h3>
    <div class="big">Leave ${fmtTime(j.deadline.leave)}</div>
    <p>${transit.map((l) => `<span class="line-tag" style="--lc:${lineColour(l.lineId, l.mode)}">${esc(l.lineName)}</span>`).join(' → ')}</p>
    <p>Train ${fmtTime(j.firstDep)} from ${esc(cleanName(j.departureStation.name))} · arrive ${fmtTime(j.arrival)} · ${j.changes === 0 ? 'direct' : `${j.changes} change${j.changes > 1 ? 's' : ''}`}</p>
    <p>Timetable from the TfL Journey Planner.</p></div>`;
}

function taxiHtml() {
  const d = S.dest; const drop = d.lat ? `&dropoff[latitude]=${d.lat}&dropoff[longitude]=${d.lon}&dropoff[nickname]=${encodeURIComponent(cleanName(d.name))}` : '';
  return `<div class="alt"><h3>Taxi and private hire — not verified by LastCall</h3>
    <p>Prices and availability come from the provider, not TfL.</p>
    <p>Cabwise (TfL): text <strong>CAB</strong> to <strong>60835</strong> for two licensed numbers near you.</p>
    <p><a href="https://m.uber.com/ul/?action=setPickup&pickup=my_location${drop}" target="_blank" rel="noopener">Open Uber</a> · <a href="https://tfl.gov.uk/modes/taxis-and-minicabs/" target="_blank" rel="noopener">TfL taxi advice</a></p></div>`;
}

// ---------- sheets ----------
const sheet = $('#sheet');
// Close on a backdrop tap only if the tap also started there: a layout change mid-tap (e.g. the
// search sheet expanding on focus) must not turn a tap on the input into a "close".
let downOnBackdrop = false;
sheet.addEventListener('pointerdown', (e) => { downOnBackdrop = e.target === sheet; });
sheet.addEventListener('click', (e) => { if ((e.target === sheet && downOnBackdrop) || e.target.closest('[data-close]')) sheet.close(); });
function openSheet(title, html, bind) {
  delete sheet.dataset.kind; $('#sheetTitle').textContent = title; $('#sheetBody').innerHTML = html; bind?.($('#sheetBody'));
  if (!sheet.open) sheet.showModal();
  $('#sheetTitle').focus({ preventScroll: true }); // not the close button, which would show a focus ring
}

function openLocationSheet() {
  openSheet('Where are you?', `
    <div class="sheet-search"><input class="text-in" id="placeQ" type="search" enterkeyhint="search" placeholder="Venue, address or postcode" autocomplete="off" aria-label="Venue, address or postcode"></div>
    <ul class="list place-list" id="placeList"></ul>
    <div class="set" id="gpsBox"><button class="secondary" style="width:100%" id="useGps" type="button">Use my current location</button>
      <small>LastCall uses your location once, to find nearby stations and walking routes. It is not stored or tracked.</small></div>`, (b) => {
    b.querySelector('#useGps').onclick = async () => {
      S.origin = null;
      try { sheet.close(); await ensureOrigin(); if (S.dest && !$('#viewHome').hidden) $('#homeNote').textContent = ''; } catch (e) { openLocationSheet(); $('#placeList').innerHTML = `<li class="group">${esc(e.message)}</li>`; }
    };
    const q = b.querySelector('#placeQ'); const ul = b.querySelector('#placeList');
    // While typing, the sheet fills the screen with the box pinned at the top, so the keyboard never hides it.
    q.addEventListener('focus', () => { sheet.classList.add('full'); b.querySelector('#gpsBox').hidden = true; });
    let t = 0;
    q.oninput = (e) => { clearTimeout(t); const v = e.target.value.trim(); if (v.length < 3) { ul.innerHTML = ''; return; } t = setTimeout(async () => {
      try {
        const res = await api.findPlaces(v);
        ul.innerHTML = res.length ? res.map((p, i) => placeLi(p, i)).join('') : '<li class="group">No places found in London</li>';
        ul.querySelectorAll('li[data-i]').forEach((li) => { li.onclick = () => { const p = res[+li.dataset.i]; setOrigin({ lat: p.lat, lon: p.lon, label: p.title || p.name, source: 'manual', at: now() }); sheet.close(); }; });
      } catch (err) { ul.innerHTML = `<li class="group">${esc(errorText(err))}</li>`; }
    }, 350); };
  });
  sheet.addEventListener('close', () => sheet.classList.remove('full'), { once: true });
}

function openAlternatives() {
  const alts = S.result.alternatives || [];
  openSheet('Alternative journeys', `${alts.map((o) => altHtml(o, S.dest.name)).join('')}
    ${alts.length < 2 ? '<p class="hero-sub">No other useful rail journeys were found. LastCall does not invent services.</p>' : ''}
    <div class="set"><button class="secondary" style="width:100%" id="nightBtn" type="button">Show night bus options</button><div id="nightOut"></div></div>`, (b) => {
    b.querySelectorAll('[data-use]').forEach((btn) => { btn.onclick = () => { S.chosenKey = btn.dataset.use; sheet.close(); showJourney(pickPrimary()); }; });
    b.querySelector('#nightBtn').onclick = async () => {
      const out = b.querySelector('#nightOut'); out.innerHTML = '<p class="meta">Searching…</p>';
      try {
        const after = Math.max(now(), S.journey.firstDep);
        const opts = await planNightOptions({ origin: S.origin, dest: S.dest, prefs: P.effectivePrefs(S.dest), now: after, api });
        out.innerHTML = opts.filter((j) => j.hasBus).map((j) => nightOptionHtml(j, now())).join('') || '<p class="meta">No bus journeys found after your last train.</p>';
      } catch (e) { out.innerHTML = `<p class="meta">${esc(errorText(e))}</p>`; }
    };
  });
}

function openReminders() {
  const pr = P.prefs(); const sup = push.pushSupport();
  const opts = [[30, '30 min'], [15, '15 min'], [5, '5 min'], [0, 'At leave time']];
  const icsTitle = () => `Leave for last train from ${cleanName(S.journey.departureStation.name)}`;
  let bg;
  if (NATIVE) bg = `<small>Reminders arrive even when LastCall is closed or you have no signal.${S.pushError ? ` <strong>${esc(S.pushError)}</strong>` : ''}</small>`;
  else if (sup.noWorker) bg = '<small>Background alerts need the LastCall Worker as the data source (Settings → Data source).</small>';
  else if (sup.needsInstall) bg = '<small><strong>On iPhone and iPad:</strong> add LastCall to your Home Screen first (Share → Add to Home Screen), then open it from the Home Screen icon and turn this on.</small>';
  else if (!sup.available) bg = '<small>This browser does not support background notifications. Use the calendar option below.</small>';
  else bg = `<div class="toggle"><span>Alert me even when LastCall is closed</span><input type="checkbox" id="pushOn" ${pr.pushEnabled ? 'checked' : ''}></div>
      <small>LastCall's server sends these at the times above. While the app is closed, your leave time is not recalculated, but you get an extra alert if a line on your journey is suspended or has severe delays. Open the app to update the plan.</small>
      <button class="secondary" id="pushTest" type="button" style="margin-top:10px;width:100%" ${pr.pushEnabled ? '' : 'hidden'}>Send a test alert</button>
      <small id="pushMsg">${S.pushError ? esc(S.pushError) : ''}</small>`;
  openSheet('Departure reminders', `
    ${remindersOn() ? '<div class="set"><button class="secondary" id="remOff" type="button" style="width:100%">Turn off reminders for this journey</button></div>' : ''}
    <div class="set"><span>Remind me before my leave time</span>
      <div class="seg" id="remSeg">${opts.map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${pr.reminders.includes(v)}">${l}</button>`).join('')}</div></div>
    <div class="set"><span>Background alerts</span>${bg}</div>
    <div class="set"><div class="toggle"><span>Alerts while the app is open</span><input type="checkbox" id="remOn" ${pr.notifications || pr.pushEnabled ? 'checked' : ''} ${pr.pushEnabled ? 'disabled' : ''}></div>
      <small>These follow every change to your leave time while LastCall is on screen.</small></div>
    <div class="set"><a class="secondary btn-link" id="icsBtn" download="lastcall.ics">Add to calendar</a>
      <small>A calendar alarm works without notifications, but it will not move if your train changes.</small></div>`, (b) => {
    const off = b.querySelector('#remOff');
    if (off) off.onclick = () => { clearReminders(); renderRemind(); sheet.close(); banner('Reminders off.', '', 2500); };
    const setIcs = () => { b.querySelector('#icsBtn').href = notify.calendarFile(S.journey.deadline.leave, icsTitle(), P.prefs().reminders); };
    b.querySelectorAll('#remSeg button').forEach((btn) => { btn.onclick = () => {
      const v = +btn.dataset.v; const cur = P.prefs().reminders; const next = cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v];
      P.setPref('reminders', next); btn.setAttribute('aria-pressed', String(next.includes(v))); setIcs(); syncPush();
    }; });
    b.querySelector('#remOn').onchange = async (e) => {
      if (e.target.checked && typeof Notification !== 'undefined' && Notification.permission === 'default') await notify.requestPermission();
      P.setPref('notifications', e.target.checked);
    };
    const msg = (t) => { const m = b.querySelector('#pushMsg'); if (m) m.textContent = t; };
    const pushOn = b.querySelector('#pushOn');
    if (pushOn) pushOn.onchange = async () => {
      pushOn.disabled = true;
      try {
        if (pushOn.checked) { await push.enablePush(); P.setPref('pushEnabled', true); syncPush(); msg('Background alerts are on for this journey.'); }
        else { await push.disablePush(); P.setPref('pushEnabled', false); P.setPref('pushAuto', false); msg('Background alerts are off.'); }
      } catch (e) { pushOn.checked = false; P.setPref('pushEnabled', false); msg(e.message); }
      pushOn.disabled = false;
      b.querySelector('#pushTest').hidden = !P.prefs().pushEnabled;
      b.querySelector('#remOn').disabled = P.prefs().pushEnabled;
    };
    const t = b.querySelector('#pushTest');
    if (t) t.onclick = async () => { t.disabled = true; try { await push.testPush(); msg('Test alert sent. It should arrive within a few seconds.'); } catch (e) { msg(e.message); } t.disabled = false; };
    setIcs();
  });
}

// ---------- LastCall Plus (iOS app only) ----------
function plusStatus() {
  if (plus.owned()) return 'Unlocked. Thank you!';
  if (plus.inTrial()) { const d = plus.trialDaysLeft(); return `Free trial: ${d} day${d === 1 ? '' : 's'} left`; }
  return plus.trialUsed() ? 'Free trial ended' : 'Try it free for 7 days';
}
const PLUS_WHY = {
  reminders: 'Reminders are part of LastCall Plus.',
  homes: 'More than one home station is part of LastCall Plus.',
  fast: 'Quicker-route warnings are part of LastCall Plus.',
};
/** The upgrade sheet. `then` runs once Plus is active (after a purchase or starting the trial). */
function openPlusSheet(reason = 'settings', then = null) {
  const done = () => { sheet.close(); banner(plus.owned() ? 'LastCall Plus is unlocked. Thank you!' : `Your free trial has started. It ends ${new Date(plus.trialEnds()).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}.`, '', 4000); then?.(); };
  const state = plus.owned() ? 'owned' : plus.inTrial() ? 'trial' : plus.trialUsed() ? 'ended' : 'new';
  const days = plus.trialDaysLeft();
  openSheet('LastCall Plus', `
    ${PLUS_WHY[reason] && state !== 'owned' ? `<p class="plus-why">${esc(PLUS_WHY[reason])}</p>` : ''}
    <ul class="plus-list">
      <li><b>Remind me</b><span>Alerts 15 and 5 minutes before your leave-by time, and when it's time to go, even with LastCall closed.</span></li>
      <li><b>Up to 3 home stations</b><span>LastCall checks them all and picks the best way home each night.</span></li>
      <li><b>Quicker-route warnings</b><span>Know when a faster route stops for the night, before you're left with the slow one.</span></li>
    </ul>
    <p class="plus-free">Always free: your last-train time, the journey, line status and I'm leaving now.</p>
    ${state === 'owned' ? '<p class="plus-state">You have LastCall Plus. Thank you for supporting it!</p>'
      : `${state === 'trial' ? `<p class="plus-state">Free trial: ${days} day${days === 1 ? '' : 's'} left.</p>` : state === 'ended' ? '<p class="plus-state">Your free trial has ended.</p>' : ''}
    ${state === 'new' ? '<button class="primary plus-cta" type="button" id="plusTrial">Try it free for 7 days</button><small class="plus-fine">Free. Nothing to pay and nothing renews.</small>' : ''}
    <button class="${state === 'new' ? 'secondary' : 'primary'} plus-cta" type="button" id="plusBuy" disabled>Unlock for good · <span id="plusPrice">…</span></button>
    <small class="plus-fine">One-time purchase. No subscription.</small>`}
    <p class="plus-msg" id="plusMsg" role="status"></p>
    <p class="plus-links"><button class="link" type="button" id="plusRestore">Restore purchases</button> · <a href="https://brijeshgor-cpu.github.io/lastcall/privacy.html" target="_blank" rel="noopener">Privacy</a> · <a href="https://www.apple.com/legal/internet-services/itunes/dev/stdeula/" target="_blank" rel="noopener">Terms of Use</a></p>`, (b) => {
    const msg = (t) => { b.querySelector('#plusMsg').textContent = t; };
    const buyBtn = b.querySelector('#plusBuy'); const trialBtn = b.querySelector('#plusTrial');
    if (buyBtn) plus.products().then((p) => {
      const pr = p[plus.PLUS_ID];
      if (pr) { b.querySelector('#plusPrice').textContent = pr.priceString; buyBtn.disabled = false; }
      else { b.querySelector('#plusPrice').textContent = '£1.99'; msg('The App Store can’t be reached right now. Try again in a moment.'); }
      if (trialBtn && !p[plus.TRIAL_ID]) trialBtn.disabled = true;
    }).catch(() => { b.querySelector('#plusPrice').textContent = '£1.99'; msg('The App Store can’t be reached right now. Try again in a moment.'); if (trialBtn) trialBtn.disabled = true; });
    const run = (btn, id) => async () => {
      btn.disabled = true; msg('');
      try { await plus.buy(id); done(); }
      catch (e) { btn.disabled = false; if (!/cancel/i.test(e?.message || '')) msg(e?.message ? `Couldn't complete that: ${e.message}` : 'Couldn’t complete that. Please try again.'); }
    };
    if (buyBtn) buyBtn.onclick = run(buyBtn, plus.PLUS_ID);
    if (trialBtn) trialBtn.onclick = run(trialBtn, plus.TRIAL_ID);
    b.querySelector('#plusRestore').onclick = async () => {
      msg('Checking your purchases…');
      try { await plus.restore(); if (plus.hasPlus()) done(); else msg(plus.trialUsed() ? 'Your free trial has ended and no purchase was found for this Apple Account.' : 'No purchases found for this Apple Account.'); }
      catch { msg('Couldn’t reach the App Store. Please try again.'); }
    };
  });
}

function openSettings() {
  const pr = P.prefs();
  const customBuf = ![5, 10, 15, 20].includes(pr.bufferMin);
  openSheet('Settings', `
    ${plus.gated() ? `<div class="set"><button class="plus-row" type="button" id="plusRow"><span><b>LastCall Plus</b><small>${esc(plusStatus())}</small></span><span aria-hidden="true">›</span></button></div>` : ''}
    <div class="set"><span>Safety buffer</span>${seg('bufferMin', [[5, '5'], [10, '10'], [15, '15'], [20, '20']], pr.bufferMin)}
      <input class="text-in" style="margin-top:8px" id="bufCustom" type="number" min="0" max="90" inputmode="numeric" placeholder="Custom (minutes)" value="${customBuf ? pr.bufferMin : ''}">
      <small>Time to spare at the station. LastCall never shrinks it to make a later train look possible.</small></div>
    <div class="set"><span>Walking pace</span>${seg('pace', Object.entries(PACE).map(([k, v]) => [k, v.label]), pr.pace)}</div>
    <div class="set"><span>Maximum walk to a station</span>${seg('maxWalkMin', [[5, '5 min'], [10, '10 min'], [15, '15 min'], [20, '20 min'], [30, '30 min']], pr.maxWalkMin)}
      <small>At your walking pace. LastCall uses real walking routes, so this is time on foot, not distance as the crow flies.</small></div>
    <div class="set"><span>Maximum changes</span>${seg('maxChanges', [[0, 'Direct'], [1, '1'], [2, '2'], [3, '3+']], pr.maxChanges)}</div>
    <div class="set toggle"><span>Step-free journeys only</span><input type="checkbox" data-bool="stepFree" ${pr.stepFree ? 'checked' : ''}></div>
    <div class="set"><div class="toggle"><span>Event mode</span><input type="checkbox" data-bool="eventMode" ${pr.eventMode ? 'checked' : ''}></div>
      ${seg('eventAllowanceMin', [[10, '10'], [15, '15'], [20, '20'], [30, '30']], pr.eventAllowanceMin)}
      <small>Extra minutes for leaving a stadium, concert or theatre, crowds and station queues. This is your allowance, not a crowd prediction.</small></div>
    <div class="set toggle"><span>Suggest night buses when trains have finished</span><input type="checkbox" data-bool="includeNightBus" ${pr.includeNightBus ? 'checked' : ''}></div>
    <div class="set"><span>Appearance</span>${seg('theme', [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']], pr.theme)}</div>
    <div class="set"><span>Coverage</span><small>London only: Underground, Overground, Elizabeth line, DLR, Trams and National Rail within the TfL network (zones 1–9). Powered by TfL Open Data. Buses are offered as alternatives. Times are timetable data unless marked Live. Connections are not guaranteed.</small></div>
    <div class="set"><small>LastCall v${APP_VERSION} · Powered by TfL Open Data</small></div>`, (b) => {
    const pr0 = b.querySelector('#plusRow'); if (pr0) pr0.onclick = () => openPlusSheet('settings');
    b.querySelectorAll('[data-seg] button').forEach((btn) => { btn.onclick = () => {
      const key = btn.closest('[data-seg]').dataset.seg; const raw = btn.dataset.v; const v = isNaN(+raw) ? raw : +raw;
      P.setPref(key, v); btn.parentElement.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === btn)));
      if (key === 'theme') applyTheme(); prefsChanged();
    }; });
    b.querySelectorAll('[data-bool]').forEach((cb) => { cb.onchange = () => { P.setPref(cb.dataset.bool, cb.checked); prefsChanged(); }; });
    b.querySelector('#bufCustom').onchange = (e) => { const v = Math.max(0, Math.min(90, Math.round(+e.target.value))); if (Number.isFinite(v) && e.target.value !== '') { P.setPref('bufferMin', v); prefsChanged(); } };
  });
}

var prefsTimer = 0;
function prefsChanged() {
  // Buffer and event allowance change only the deadline; search settings need a new plan.
  clearTimeout(prefsTimer);
  prefsTimer = setTimeout(() => { if (S.journey && !$('#viewJourney').hidden) plan({ reason: 'Your settings changed.' }); }, 600);
}

// ---------- chrome ----------
function showView(v) {
  const from = S.view; S.view = v;
  const depth = { home: 0, journey: 1, other: 1, go: 2 };
  if (depth[v] > depth[from]) history.pushState({ lc: v }, '');
  else if (depth[v] === depth[from] && v !== from && history.state?.lc) history.replaceState({ lc: v }, '');
  $('#viewHome').hidden = v !== 'home'; $('#viewJourney').hidden = v !== 'journey'; $('#viewOther').hidden = v !== 'other'; $('#viewGo').hidden = v !== 'go';
  $('#brand').hidden = v !== 'home'; $('#appVersion').hidden = true; $('#btnBackTop').hidden = v === 'home';
  $('#backText').textContent = v === 'go' ? 'Countdown' : v === 'journey' && S.dest ? cleanName(S.dest.name) : 'Change';
  $('#btnRefresh').hidden = v !== 'journey'; $('#btnShare').hidden = v !== 'journey';
  if (v === 'home') { renderChips(); renderPlanNote(); }
  if (v !== 'journey' && v !== 'go') hideLeaveNow();
  renderAwake();
  if (from === v) return;
  window.scrollTo(0, 0);
}
function loading(text) { $('#loading').hidden = !text; if (text) $('#loadingText').textContent = `${text}…`; }
var bannerTimer = 0; // var: banner() can run during boot, before this line executes
function banner(text, cls = '', ms = 0) {
  if (MOCK && cls !== 'mock' && $('#banner').classList.contains('mock')) { console.info(text); return; }
  const b = $('#banner'); b.textContent = text; b.className = `banner ${cls}`; b.hidden = false;
  clearTimeout(bannerTimer); if (ms) bannerTimer = setTimeout(() => { b.hidden = true; }, ms);
}
function updateDataStatus() {
  const pill = $('#dataStatus');
  let text = '';
  if (MOCK) text = 'Mock data';
  else if (!navigator.onLine) text = 'Offline';
  else if (S.cached) text = 'Saved plan';
  else if (tfl.stats.lastError === 'rate') text = 'Rate limited';
  else if (S.result && Date.now() - Math.max(S.statusAt, S.result.searchedAt) > CONFIG.staleAfterMs) text = 'Data may be out of date';
  pill.hidden = !text; pill.textContent = text;
  pill.onclick = () => banner(text === 'Offline' ? 'You are offline. Any journey shown is cached and not live.' : text === 'Saved plan' ? 'This plan was saved earlier and is not live. LastCall updates it automatically when you are back online.' : text);
}
function applyTheme() { const t = P.prefs().theme; document.documentElement.dataset.theme = t === 'auto' ? '' : t; if (t === 'auto') delete document.documentElement.dataset.theme; }
function registerSW() {
  if (NATIVE) return; // the iOS app has its files built in
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  // The app opens from its stored copy, so a new version takes over in the background.
  // Switch to it straight away on the home screen; mid-journey, say so rather than interrupt.
  const hadController = !!navigator.serviceWorker.controller; let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloaded) return;
    // At most one automatic reload a minute, so an update can never cause a reload loop.
    const last = +sessionStorage.getItem('lc.reloadedAt') || 0;
    if (S.view === 'home' && !sheet.open && Date.now() - last > 60_000) { reloaded = true; sessionStorage.setItem('lc.reloadedAt', String(Date.now())); location.reload(); }
    else banner('A new version of LastCall is ready. It will load next time you open the app.', '', 8000);
  });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
}
