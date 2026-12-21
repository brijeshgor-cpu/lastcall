// First-run setup: Home, your lines, alerts. Shown once to new installs; Skip is always available.
import * as P from './prefs.js';
import { STATUS_LINES } from './status.js';
import { lineColour } from './lines.js';
import { $, esc, cleanName } from './ui.js';

const COMMON = ['jubilee', 'metropolitan', 'central', 'northern', 'piccadilly', 'victoria', 'elizabeth', 'district'];
const NAMES = Object.fromEntries(STATUS_LINES);
const MODE = { tube: 'Underground', overground: 'Overground', 'elizabeth-line': 'Elizabeth line', dlr: 'DLR', tram: 'Tram', 'national-rail': 'Rail' };

/**
 * deps: { api, tfl, push, notify, mock, onDone(home) }
 */
export function runSetup({ api, tfl, push, notify, mock, onDone }) {
  const box = $('#setup'); const body = $('#setupBody');
  const st = { step: 0, home: P.homeStation(), lines: new Set(P.prefs().favLines), homeLines: [], showAll: false, picked: false };
  box.hidden = false; document.documentElement.classList.add('setup-open');

  const finish = () => {
    P.setPref('onboarded', true); P.setPref('homeOffered', true);
    box.hidden = true; document.documentElement.classList.remove('setup-open');
    onDone(st.home);
  };

  function render() {
    box.querySelectorAll('.dots i').forEach((d, i) => d.classList.toggle('on', i <= st.step));
    $('#setupStep').textContent = `Step ${st.step + 1} of 3`;
    const back = $('#setupBack'); const next = $('#setupNext');
    back.textContent = st.step === 0 ? 'Skip' : 'Back';
    if (st.step === 0) stepHome(next);
    else if (st.step === 1) stepLines(next);
    else stepAlerts(next, back);
    $('#setupH').focus({ preventScroll: true });
  }

  function stepHome(next) {
    $('#setupH').textContent = "Where's home?";
    $('#setupP').textContent = "We'll keep it one tap away, so finding your last train home takes a second.";
    next.textContent = 'Next'; next.disabled = false;
    body.innerHTML = `<input class="text-in ob-in" id="obQ" type="search" enterkeyhint="search" autocomplete="off" placeholder="Your home station" aria-label="Your home station" value="${st.home ? esc(cleanName(st.home.name)) : ''}">
      <ul class="list ob-res" id="obRes" role="listbox" aria-label="Stations"></ul>
      <p class="ob-note">${st.home ? '' : 'Not sure yet? You can set it later from Places on the home screen.'}</p>`;
    const q = body.querySelector('#obQ'); const ul = body.querySelector('#obRes');
    if (st.home) ul.innerHTML = resultLi(st.home, 0, true);
    let t = 0;
    q.oninput = () => { clearTimeout(t); const v = q.value.trim(); if (v.length < 2) { ul.innerHTML = ''; return; } t = setTimeout(async () => {
      try {
        const res = await api.searchStations(v);
        ul.innerHTML = res.length ? res.slice(0, 5).map((s, i) => resultLi(s, i, st.home?.icsId === s.icsId)).join('') : '<li class="group">No matching London stations</li>';
        ul.querySelectorAll('li[data-i]').forEach((li) => { li.onclick = () => {
          const s = res[+li.dataset.i]; if (st.home?.icsId !== s.icsId) st.homeLines = [];
          st.home = s; q.value = cleanName(s.name); q.blur();
          ul.innerHTML = resultLi(s, 0, true);
        }; });
      } catch { ul.innerHTML = '<li class="group">Station search is unavailable right now. You can set Home later.</li>'; }
    }, 250); };
  }
  function resultLi(s, i, on) {
    const modes = [...new Set((s.modes || []).map((m) => MODE[m]).filter(Boolean))].join(', ');
    return `<li role="option" data-i="${i}" aria-selected="${on}" class="${on ? 'on' : ''}"><span><span>${esc(cleanName(s.name))}</span><div class="sub">${esc(['Station', modes].filter(Boolean).join(' · '))}</div></span>${on ? '<span class="tick" aria-hidden="true">✓</span>' : ''}</li>`;
  }

  async function homeLines() {
    // Pre-pick the lines that serve the home station (TfL lists them for nearby stops).
    if (!st.home || st.homeLines.length || mock || !Number.isFinite(st.home.lat)) return;
    try {
      const near = await tfl.nearbyStations(st.home.lat, st.home.lon, 400);
      const match = near.find((n) => n.icsId === st.home.icsId) || near[0];
      st.homeLines = (match?.lines || []).filter((id) => NAMES[id]);
      if (!st.picked) st.homeLines.forEach((id) => st.lines.add(id));
    } catch { /* optional */ }
  }

  async function stepLines(next) {
    $('#setupH').textContent = 'Which lines do you use?';
    $('#setupP').textContent = 'Their status shows on your home screen.';
    next.textContent = 'Next'; next.disabled = false;
    body.innerHTML = '<p class="ob-note">Loading lines…</p>';
    await homeLines();
    if (st.step !== 1) return;
    if (st.homeLines.length) $('#setupP').textContent = 'Their status shows on your home screen. Lines at your home station are picked already.';
    const ids = st.showAll ? STATUS_LINES.map(([id]) => id) : [...new Set([...st.homeLines, ...st.lines, ...COMMON])].slice(0, Math.max(8, st.lines.size));
    body.innerHTML = `<div class="lgrid" role="group" aria-label="Lines">${ids.map((id) => `<button type="button" class="lt" data-l="${id}" aria-pressed="${st.lines.has(id)}"><span class="b" style="--lc:${lineColour(id)}"></span><span class="n">${esc(NAMES[id])}</span><span class="st" aria-hidden="true">${st.lines.has(id) ? '★' : '☆'}</span></button>`).join('')}</div>
      ${st.showAll ? '' : '<button class="link ob-all" id="obAll" type="button">Show all lines (Overground routes, DLR, trams)</button>'}`;
    body.querySelectorAll('[data-l]').forEach((b) => { b.onclick = () => {
      const id = b.dataset.l; st.picked = true;
      if (st.lines.has(id)) st.lines.delete(id); else st.lines.add(id);
      b.setAttribute('aria-pressed', String(st.lines.has(id))); b.querySelector('.st').textContent = st.lines.has(id) ? '★' : '☆';
    }; });
    const all = body.querySelector('#obAll'); if (all) all.onclick = () => { st.showAll = true; stepLines(next); };
  }

  function stepAlerts(next, back) {
    const sup = push.pushSupport();
    $('#setupH').textContent = 'Get a nudge when it’s time to go';
    $('#setupP').textContent = 'LastCall reminds you before your leave-by time and warns you if a line on your journey is suspended.';
    next.textContent = 'Turn on alerts'; next.disabled = false;
    const ios = sup.needsInstall ? '<p class="ob-note"><strong>On iPhone:</strong> add LastCall to your Home Screen first (Share, then Add to Home Screen) to get alerts while the app is closed. Until then, alerts appear while LastCall is open.</p>' : '';
    body.innerHTML = `<ul class="ob-list"><li>15 and 5 minutes before you need to leave, and at leave time</li><li>A warning if your line is suspended or badly delayed</li><li>Change these any time in Reminders</li></ul>${ios}<p class="ob-note" id="obMsg" role="status"></p>
      <button class="link ob-all" id="obNotNow" type="button">Not now</button>`;
    body.querySelector('#obNotNow').onclick = () => { P.setPref('pushAuto', false); finish(); };
    next.onclick = async () => {
      next.disabled = true;
      try {
        if (!mock && sup.available && !sup.needsInstall && sup.permission !== 'denied') { await push.enablePush(); P.setPref('pushEnabled', true); }
        else if (typeof Notification !== 'undefined' && Notification.permission === 'default') await notify.requestPermission();
        P.setPref('notifications', true);
      } catch { body.querySelector('#obMsg').textContent = 'Alerts could not be turned on. You can try again from Reminders.'; next.disabled = false; next.textContent = 'Continue'; next.onclick = finish; return; }
      finish();
    };
    back.onclick = () => { st.step = 1; wire(); render(); };
  }

  function wire() {
    $('#setupBack').onclick = () => { if (st.step === 0) finish(); else { st.step -= 1; render(); } };
    $('#setupNext').onclick = () => {
      if (st.step === 0 && st.home) P.setHome(st.home);
      if (st.step === 1) P.setPref('favLines', STATUS_LINES.map(([id]) => id).filter((id) => st.lines.has(id)));
      st.step += 1; render();
    };
  }
  wire(); render();
}
