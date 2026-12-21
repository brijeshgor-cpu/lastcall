// Location service. Asks for permission only when a plan is requested; no background tracking.
export class LocationError extends Error { constructor(kind, msg) { super(msg); this.kind = kind; } }

export function getPosition({ timeout = 12_000 } = {}) {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject(new LocationError('unsupported', 'This browser cannot share your location. Enter a venue or address instead.'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, accuracyM: Math.round(p.coords.accuracy), at: Date.now(), source: 'gps' }),
      (e) => reject(new LocationError(e.code === 1 ? 'denied' : e.code === 3 ? 'timeout' : 'unavailable',
        e.code === 1 ? 'Location access is off. Enter a venue or address, or allow location in your browser settings.'
          : 'Your location could not be determined. Enter a venue or address instead.')),
      { enableHighAccuracy: true, timeout, maximumAge: 60_000 },
    );
  });
}

export async function permissionState() {
  try { return (await navigator.permissions.query({ name: 'geolocation' })).state; } catch { return 'unknown'; }
}

// Location coverage check uses the same box as station search.
import { inLondonArea } from './tfl.js';
export function inCoverage({ lat, lon }) { return inLondonArea(lat, lon); }
