// Departure reminders.
// Browsers cannot schedule notifications for a closed web app (Notification Triggers never shipped),
// so in-app reminders fire only while LastCall is open. They are evaluated against the *current*
// deadline on every tick, so they follow any recalculation automatically.
// For a reminder that survives the app closing, we offer a calendar (.ics) alarm, which does not update.
import { fmtTime, fmtCountdown } from './time.js';
const fired = new Set();

export const support = () => ({
  notifications: typeof Notification !== 'undefined',
  permission: typeof Notification !== 'undefined' ? Notification.permission : 'unsupported',
  background: false,
});

export async function requestPermission() {
  if (typeof Notification === 'undefined') return 'unsupported';
  return Notification.requestPermission();
}

export function checkReminders(now, leave, reminders, journeyKey, enabled, system = true) {
  if (!enabled) return null;
  for (const m of [...reminders].sort((a, b) => a - b)) {
    const at = leave - m * 60_000; const id = `${journeyKey}:${m}:${leave}`;
    if (now >= at && now < at + 90_000 && !fired.has(id)) {
      fired.add(id);
      const body = m === 0 ? 'Leave now to catch your last train home.'
        : m >= 15 ? `Time to wrap up. You need to leave in ${m} minutes to catch your last train home.`
          : `Get ready. Leave in ${m} minutes (by ${fmtTime(leave)}).`;
      if (system) show(body); // with background alerts on, the server sends the notification
      return body;
    }
  }
  return null;
}

export async function show(body) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) return reg.showNotification('LastCall', { body, icon: 'icons/icon.svg', tag: 'lastcall-reminder', renotify: true });
    new Notification('LastCall', { body });
  } catch { /* ignore */ }
}

/** .ics with alarms; works when the app is closed but will not follow later recalculations. */
export function calendarFile(leave, title, reminders) {
  const f = (t) => new Date(t).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const alarms = reminders.map((m) => `BEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:${title}\r\nTRIGGER:-PT${m}M\r\nEND:VALARM`).join('\r\n');
  const ics = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//LastCall//EN\r\nBEGIN:VEVENT\r\nUID:${leave}@lastcall\r\nDTSTAMP:${f(Date.now())}\r\nDTSTART:${f(leave)}\r\nDTEND:${f(leave + 300_000)}\r\nSUMMARY:${title}\r\n${alarms}\r\nEND:VEVENT\r\nEND:VCALENDAR`;
  return URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
}
export { fmtCountdown };
