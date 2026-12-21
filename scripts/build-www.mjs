// Copies the web app into www/ for the iOS app (Capacitor). The service worker is left out:
// the app ships its files inside the bundle, so it needs no offline cache of its own.
import { cpSync, rmSync, mkdirSync } from 'node:fs';
const out = 'www';
rmSync(out, { recursive: true, force: true }); mkdirSync(out);
for (const f of ['index.html', 'manifest.webmanifest', 'css', 'js', 'icons']) cpSync(f, `${out}/${f}`, { recursive: true });
console.log('www/ ready');
