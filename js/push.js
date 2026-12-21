// Background reminders via Web Push, delivered by the LastCall Worker.
// The app sends the Worker its current leave time; the Worker's per-minute cron sends the alerts,
// so they arrive with the app closed. The leave time is only recalculated when the app is open;
// while closed, the Worker sends an extra alert if a line on the journey is suspended.
import { CONFIG } from './config.js';

const isApple = () => /iPhone|iPad|Macintosh/.test(navigator.userAgent) && 'ontouchend' in document;
const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

export function pushSupport() {
  const apis = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const viaWorker = !/api\.tfl\.gov\.uk/.test(CONFIG.apiBase);
  return {
    available: apis && viaWorker,
    needsInstall: isApple() && !standalone(),   // iOS/iPadOS only allow push for Home Screen apps
    noWorker: !viaWorker,
    permission: typeof Notification !== 'undefined' ? Notification.permission : 'unsupported',
  };
}

function deviceId() {
  let id = localStorage.getItem('lc.device');
  if (!id) { id = (crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^a-zA-Z0-9-]/g, ''); localStorage.setItem('lc.device', id); }
  return id;
}

function keyToBytes(b64) {
  const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

async function call(method, path, body) {
  const res = await fetch(`${CONFIG.apiBase}${path}`, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if ([404, 405, 501].includes(res.status) && !data.error?.startsWith?.('valid')) throw new Error(data.error && res.status === 501 ? data.error : 'Background alerts are not set up on the LastCall server yet.');
  if (!res.ok) throw new Error(data.error || `Server returned ${res.status}`);
  return data;
}

async function subscription(create) {
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub && create) {
    const { publicKey } = await call('GET', '/push/key');
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(publicKey) });
  }
  return sub;
}

/** Must be called from a tap (browsers require a user gesture for the permission prompt). */
export async function enablePush() {
  const sup = pushSupport();
  if (sup.noWorker) throw new Error('Background alerts need the LastCall Worker as the data source.');
  if (sup.needsInstall) throw new Error('Add LastCall to your Home Screen first, then open it from there.');
  if (!sup.available) throw new Error('This browser does not support background notifications.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Notifications are blocked for LastCall. Allow them in your device settings.');
  await subscription(true);
  lastSig = '';
}

export async function disablePush() {
  await clearSchedule().catch(() => {});
  const sub = await subscription(false).catch(() => null);
  await sub?.unsubscribe().catch(() => {});
}

let lastSig = '';
/** Send the current plan to the Worker. Cheap to call often: only sends when something changed. */
export async function syncSchedule({ leave, reminders, station, destination, lines }) {
  const sub = await subscription(false);
  if (!sub) return false;
  const sig = JSON.stringify([leave, reminders, station, lines, sub.endpoint]);
  if (sig === lastSig) return true;
  await call('PUT', '/push/schedule', { id: deviceId(), subscription: sub.toJSON(), leave, reminders, station, destination, lines });
  lastSig = sig;
  return true;
}

export async function clearSchedule() {
  if (!lastSig) return;
  lastSig = '';
  await call('DELETE', `/push/schedule?id=${encodeURIComponent(deviceId())}`);
}

export async function testPush() {
  const sub = await subscription(false);
  if (!sub) throw new Error('Turn on background alerts first.');
  await call('POST', '/push/test', { subscription: sub.toJSON() });
}
