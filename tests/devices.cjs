const { chromium, devices } = require('playwright');
const out = process.argv[2];
const LIST = [
  ['iPhone SE', devices['iPhone SE']], ['iPhone SE (3rd gen)', devices['iPhone SE (3rd gen)']], ['iPhone 13 Mini', devices['iPhone 13 Mini']],
  ['iPhone 16 Pro Max', devices['iPhone 16 Pro Max']], ['iPhone 15 landscape', devices['iPhone 15 landscape']],
  ['Pixel 7', devices['Pixel 7']], ['Galaxy S9+', devices['Galaxy S9+']], ['Galaxy A55', devices['Galaxy A55']], ['Moto G4', devices['Moto G4']],
  ['Galaxy Z Fold 7 Cover', devices['Galaxy Z Fold 7 Cover']], ['Pixel 7 landscape', devices['Pixel 7 landscape']],
  ['Android large text (≈130%)', { ...devices['Pixel 7'], viewport: { width: 317, height: 704 } }],
];
const overflow = (tag) => `(() => { const W = innerWidth; const bad = [];
  for (const el of document.querySelectorAll('body *')) { const r = el.getBoundingClientRect(); if (!r.width || !el.offsetParent && getComputedStyle(el).position !== 'fixed') continue;
    if (r.right > W + 1 || r.left < -1) { let p = el.parentElement, clipped = false; while (p) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'hidden' || o === 'scroll') { clipped = true; break; } p = p.parentElement; } if (!clipped) bad.push((el.id ? '#' + el.id : el.className || el.tagName) + ':' + Math.round(r.right)); } }
  return { tag: '${tag}', docW: document.documentElement.scrollWidth, W, bad: [...new Set(bad)].slice(0, 6) }; })()`;
(async () => {
  const b = await chromium.launch(); const report = [];
  for (const [name, d] of LIST) {
    const ctx = await b.newContext({ ...d, colorScheme: 'dark' }); const p = await ctx.newPage(); const errs = [];
    p.on('pageerror', (e) => errs.push(e.message)); await p.route(/^https:\/\//, (r) => r.abort());
    await p.goto('http://localhost:8765/?mock=1&at=23:20'); await p.waitForTimeout(900);
    const res = [await p.evaluate(overflow('home'))];
    await p.tap('#destInput'); await p.keyboard.type('Harr'); await p.waitForTimeout(800); await p.tap('#destList li[data-id]'); await p.waitForTimeout(300);
    await p.tap('#btnFind'); await p.waitForTimeout(4500);
    res.push(await p.evaluate(overflow('journey')));
    const slug = name.replace(/[^a-z0-9]+/gi, '-');
    await p.screenshot({ path: `${out}/dev/${slug}-journey.png` });
    await p.tap('#btnGo'); await p.waitForTimeout(1200); res.push(await p.evaluate(overflow('go')));
    await p.screenshot({ path: `${out}/dev/${slug}-go.png` });
    await p.goBack(); await p.waitForTimeout(300); const v1 = await p.evaluate(() => [...document.querySelectorAll('main')].find((m) => !m.hidden).id);
    await p.tap('#btnSettings'); await p.waitForTimeout(300); res.push(await p.evaluate(overflow('settings')));
    await p.goBack(); await p.waitForTimeout(300); const sheetOpen = await p.evaluate(() => document.querySelector('#sheet').open);
    await p.goBack(); await p.waitForTimeout(300); const v2 = await p.evaluate(() => [...document.querySelectorAll('main')].find((m) => !m.hidden).id);
    // First-run setup and the places sheet fit too.
    await p.evaluate(() => localStorage.clear()); await p.goto('http://localhost:8765/?mock=1&at=23:20&setup=1'); await p.waitForTimeout(800);
    const fits = () => { const n = document.querySelector('#setupNext').getBoundingClientRect(); const s = document.querySelector('#setup'); return { tag: 'setup', W: innerWidth, docW: s.scrollWidth, bad: n.bottom > innerHeight || n.right > innerWidth ? ['Next off-screen'] : [] }; };
    res.push(await p.evaluate(fits)); await p.tap('#setupNext'); await p.waitForTimeout(500); res.push(await p.evaluate(fits));
    await p.screenshot({ path: `${out}/dev/${slug}-setup-lines.png` });
    await p.tap('#setupNext'); await p.waitForTimeout(300); await p.tap('#obNotNow'); await p.waitForTimeout(300);
    await p.tap('#chipsLabel'); await p.waitForTimeout(300); res.push(await p.evaluate(overflow('places')));
    report.push({ name, size: `${d.viewport.width}x${d.viewport.height}`, back: `${v1},sheet:${sheetOpen},${v2}`, problems: res.filter((r) => r.bad.length || r.docW > r.W).map((r) => `${r.tag} docW=${r.docW} ${r.bad.join(' ')}`), errs });
    await ctx.close();
  }
  for (const r of report) console.log(JSON.stringify(r));
  await b.close();
})();
