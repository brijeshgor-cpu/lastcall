// Group sharing. Shares station names and times only; never coordinates.
import { fmtTime } from './time.js';
export function shareText(j, destName) {
  return `LastCall\nLeaving ${j.departureStation.name} by ${fmtTime(j.deadline.leave)}.\nDestination: ${destName}\nEstimated arrival: ${fmtTime(j.arrival)}`;
}
export async function share(text) {
  if (navigator.share) { try { await navigator.share({ title: 'LastCall', text }); return 'shared'; } catch (e) { if (e.name === 'AbortError') return 'cancelled'; } }
  try { await navigator.clipboard.writeText(text); return 'copied'; } catch { return 'failed'; }
}
