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
  const st = { step: 0, homes: P.homes().map((h) => ({ ...h, doorMin: h.doorMin || 5 })), lines: new Set(P.prefs().favLines), homeLines: [], linesFor: '', showAll: false, picked: false };
  box.hidden = false; document.documentElement.classList.add('setup-open');

  const finish = () => {
    P.setPref('onboarded', true); P.setPref('homeOffered', true);
    box.hidden = true; document.documentElement.classList.remove('setup-open');
    onDone(st.homes[0]?.station || null);
  };

  function render() {
    box.querySelectorAll('.dots i').forEach((d, i) => d.classList.toggle('on', i <= st.step));
    $('#setupStep').textContent = `Step ${st.step + 1} of 3`;
    $('#setupIntro').hidden = st.step !== 0;
    const back = $('#setupBack'); const next = $('#setupNext');
    back.textContent = st.step === 0 ? 'Skip' : 'Back';
    if (st.step === 0) stepHome(next);
    else if (st.step === 1) stepLines(next);
    else stepAlerts(next, back);
    $('#setupH').focus({ preventScroll: true });
  }

  const DOOR = [2, 5, 10, 15, 20, 30];
  function stepHome(next) {
    $('#setupH').textContent = "Where's home?";
    $('#setupP').textContent = 'Add the station you go home to. If you can get home from more than one, add up to 3: LastCall checks them all and picks the best each night.';
    next.textContent = 'Next'; next.disabled = false;
    const full = st.homes.length >= P.MAX_HOMES;
    body.innerHTML = `<div class="ob-homes">${st.homes.map((h, i) => `<div class="ob-home">
        <div class="ob-home-top"><span><b>${esc(cleanName(h.station.name))}</b><small>${i === 0 ? 'Main home station' : 'Also home'}</small></span><button class="link" type="button" data-rm="${i}" aria-label="Remove ${esc(cleanName(h.station.name))}">Remove</button></div>
        <div class="ob-door"><span id="dl${i}">Walk to your door</span><div class="seg" role="group" aria-labelledby="dl${i}">${DOOR.map((m) => `<button type="button" data-door="${i}" data-m="${m}" aria-pressed="${h.doorMin === m}">${m} min</button>`).join('')}</div></div></div>`).join('')}</div>
      ${full ? '' : `<input class="text-in ob-in" id="obQ" type="search" enterkeyhint="search" autocomplete="off" placeholder="${st.homes.length ? 'Add another station (optional)' : 'Your home station'}" aria-label="${st.homes.length ? 'Add another home station' : 'Your home station'}">
      <ul class="list ob-res" id="obRes" role="listbox" aria-label="Stations"></ul>`}
      <p class="ob-note">${st.homes.length ? 'Walk time is from the station to your front door. LastCall uses it to tell you when you’ll actually be home.' : 'Not sure yet? You can set it later from Places on the home screen.'}</p>`;
    body.querySelectorAll('[data-rm]').forEach((b) => { b.onclick = () => { st.homes.splice(+b.dataset.rm, 1); st.homeLines = []; stepHome(next); }; });
    body.querySelectorAll('[data-door]').forEach((b) => { b.onclick = () => {
      st.homes[+b.dataset.door].doorMin = +b.dataset.m;
      b.parentElement.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    }; });
    const q = body.querySelector('#obQ'); const ul = body.querySelector('#obRes'); if (!q) return;
    let t = 0;
    q.oninput = () => { clearTimeout(t); const v = q.value.trim(); if (v.length < 2) { ul.innerHTML = ''; return; } t = setTimeout(async () => {
      try {
        const res = (await api.searchStations(v)).filter((x) => !st.homes.some((h) => h.station.icsId === x.icsId));
        ul.innerHTML = res.length ? res.slice(0, 5).map((x, i) => resultLi(x, i)).join('') : '<li class="group">No matching London stations</li>';
        ul.querySelectorAll('li[data-i]').forEach((li) => { li.onclick = () => {
          st.homes.push({ station: res[+li.dataset.i], doorMin: 5 }); st.homeLines = [];
          stepHome(next); body.querySelector('.ob-home:last-child')?.scrollIntoView({ block: 'nearest' });
        }; });
      } catch { ul.innerHTML = '<li class="group">Station search is unavailable right now. You can set Home later.</li>'; }
    }, 250); };
  }
  function resultLi(s, i) {
    const modes = [...new Set((s.modes || []).map((m) => MODE[m]).filter(Boolean))].join(', ');
    return `<li role="option" data-i="${i}" aria-selected="false"><span><span>${esc(cleanName(s.name))}</span><div class="sub">${esc(['Station', modes].filter(Boolean).join(' · '))}</div></span><span class="add" aria-hidden="true">+ Add</span></li>`;
  }

  async function homeLines() {
    // Pre-pick the lines that serve your home stations (TfL lists them for nearby stops).
    const key = st.homes.map((h) => h.station.icsId).join(',');
    if (!st.homes.length || st.linesFor === key || mock) return;
    st.linesFor = key; st.homeLines = [];
    await Promise.all(st.homes.map(async ({ station: h }) => {
      if (!Number.isFinite(h.lat)) return;
      try {
        const near = await tfl.nearbyStations(h.lat, h.lon, 400);
        const match = near.find((n) => n.icsId === h.icsId) || near[0];
        (match?.lines || []).filter((id) => NAMES[id] && !st.homeLines.includes(id)).forEach((id) => st.homeLines.push(id));
      } catch { /* optional */ }
    }));
    if (!st.picked) st.homeLines.forEach((id) => st.lines.add(id));
  }

  async function stepLines(next) {
    $('#setupH').textContent = 'Which lines do you use?';
    $('#setupP').textContent = 'Their status shows on your home screen.';
    next.textContent = 'Next'; next.disabled = false;
    body.innerHTML = '<p class="ob-note">Loading lines…</p>';
    await homeLines();
    if (st.step !== 1) return;
    if (st.homeLines.length) $('#setupP').textContent = `Their status shows on your home screen. Lines at your home station${st.homes.length > 1 ? 's' : ''} are picked already.`;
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
    const ios = installHtml(sup.needsInstall);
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

  // "Add to Home Screen" help, unless LastCall is already running as an installed app.
  function installHtml(iosAlertsNeedIt) {
    const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    if (installed) return '';
    const ua = navigator.userAgent; const isIOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    const isAndroid = /Android/.test(ua);
    const iphone = `<details class="ob-inst"${isIOS ? ' open' : ''}><summary>iPhone and iPad (Safari)</summary><ol>
      <li>Tap the <b>Share</b> button (the square with an arrow, in the toolbar).</li><li>Scroll down and tap <b>Add to Home Screen</b>.</li><li>Tap <b>Add</b>, then open LastCall from its new icon.</li></ol></details>`;
    const android = `<details class="ob-inst"${isAndroid ? ' open' : ''}><summary>Android (Chrome)</summary><ol>
      <li>Tap the <b>⋮</b> menu at the top right.</li><li>Tap <b>Add to Home screen</b> (or <b>Install app</b>).</li><li>Tap <b>Install</b> or <b>Add</b>, then open LastCall from its new icon.</li></ol></details>`;
    return `<div class="ob-install"><h2>Add LastCall to your Home Screen</h2>
      <p>It opens like an app, full screen and one tap away.${iosAlertsNeedIt ? ' On iPhone this is also what lets alerts reach you while LastCall is closed.' : ''}</p>
      ${isAndroid ? android + iphone : iphone + android}</div>`;
  }

  function wire() {
    $('#setupBack').onclick = () => { if (st.step === 0) finish(); else { st.step -= 1; render(); } };
    $('#setupNext').onclick = () => {
      if (st.step === 0) P.setHomes(st.homes);
      if (st.step === 1) P.setPref('favLines', STATUS_LINES.map(([id]) => id).filter((id) => st.lines.has(id)));
      st.step += 1; render();
    };
  }
  wire(); render();
}
