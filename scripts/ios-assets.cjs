// Renders the iOS app icon (1024 px, no transparency, as Apple requires) and launch images from icons/icon-full.svg.
const { chromium } = require('playwright'); const fs = require('fs'); const { execSync } = require('child_process'); // eslint-disable-line no-unused-vars
(async () => {
  const svg = fs.readFileSync('icons/icon-full.svg', 'utf8'); const rounded = fs.readFileSync('icons/icon.svg', 'utf8');
  const b = await chromium.launch(); const pg = await b.newPage({ viewport: { width: 1024, height: 1024 } });
  await pg.setContent(`<html><body style="margin:0;background:#0E1524">${svg.replace('<svg ', '<svg width="1024" height="1024" ')}</body></html>`);
  await pg.screenshot({ path: 'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png', omitBackground: false });
  const sp = await b.newPage({ viewport: { width: 2732, height: 2732 } });
  await sp.setContent(`<html><body style="margin:0;background:#0A0E15;display:grid;place-items:center;height:100vh">${rounded.replace('<svg ', '<svg width="360" height="360" ')}</body></html>`);
  for (const n of ['splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png']) await sp.screenshot({ path: `ios/App/App/Assets.xcassets/Splash.imageset/${n}` });
  await b.close();
})();
