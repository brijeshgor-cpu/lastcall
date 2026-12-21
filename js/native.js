// Native iOS app (Capacitor) helpers. On the website these all do nothing.
// Reminders are scheduled on the phone itself, so they arrive with the app closed and with no signal.
const cap = () => window.Capacitor;
export const isNative = () => !!cap()?.isNativePlatform?.();
const LN = () => cap()?.Plugins?.LocalNotifications;
const FIRST_ID = 100;

export async function askNotify() {
  const ln = LN(); if (!ln) return 'unsupported';
  try {
    const p = await ln.checkPermissions();
    if (p.display === 'granted' || p.display === 'denied') return p.display;
    return (await ln.requestPermissions()).display;
  } catch { return 'denied'; }
}

function body(m, leave, station) {
  const t = new Date(leave).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' });
  if (m === 0) return `Leave now to catch your last train home${station ? ` from ${station}` : ''}.`;
  if (m >= 15) return `Time to wrap up. Leave in ${m} minutes (by ${t}) to catch your last train home.`;
  return `Get ready. Leave in ${m} minutes (by ${t}).`;
}

/** Replaces any scheduled reminders. Returns 'ok', 'denied' or 'unsupported'. */
export async function scheduleReminders({ leave, reminders, station }) {
  const ln = LN(); if (!ln) return 'unsupported';
  await cancelReminders();
  const perm = await askNotify(); if (perm !== 'granted') return perm;
  const notifications = reminders.map((m) => ({ id: FIRST_ID + m, title: 'LastCall', body: body(m, leave, station), schedule: { at: new Date(leave - m * 60_000), allowWhileIdle: true } }))
    .filter((n) => n.schedule.at.getTime() > Date.now());
  if (notifications.length) await ln.schedule({ notifications });
  return 'ok';
}

export async function cancelReminders() {
  const ln = LN(); if (!ln) return;
  try {
    const p = await ln.getPending();
    if (p.notifications?.length) await ln.cancel({ notifications: p.notifications.map((n) => ({ id: n.id })) });
  } catch { /* nothing scheduled */ }
}
