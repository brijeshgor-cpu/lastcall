# LastCall

*Enjoy your night. Know when to leave.*

A last-train companion for London. Pick a destination station; LastCall finds your location, nearby stations,
the walk, the last complete rail journey that still connects, and counts down to the moment you need to leave.

## Run
```
npm run serve        # http://localhost:8080
npm test             # engine tests (synthetic data)
NODE_USE_ENV_PROXY=1 node tests/live/live-check.mjs "51.5129,-0.1243" 1000102 21:00 2027-01-06   # live TfL check
```
Open `http://localhost:8080/?mock=1&at=23:30` to explore the interface on a clearly labelled synthetic network
(development only). Without `?mock`, the app uses the live TfL Unified API.

## Deploy
- **Front end:** any static HTTPS host; GitHub Pages works as-is (relative paths, no build step).
- **Worker setup (Cloudflare dashboard):** paste `worker/src/index.js`; add secret `TFL_APP_KEY`, text variable
  `ALLOWED_ORIGINS`, KV binding `LASTCALL_KV`, and a cron trigger `* * * * *` (background alerts).
- **Optional proxy:** `cd worker && npx wrangler deploy && npx wrangler secret put TFL_APP_KEY`, then set
  Settings → Data source to the Worker URL (or set `window.LASTCALL_CONFIG = { apiBase }` before `js/app.js`).

## Structure
| Module | Role |
|---|---|
| `js/location.js` | Geolocation, permission, coverage check |
| `js/tfl.js` | TfL adapter: station search, nearby stations, journeys, walking, line status, arrivals, places |
| `js/journey-model.js` | Normalises TfL journeys, validates connections |
| `js/planner.js` | Last-viable-journey engine, station comparison, alternatives, night options |
| `js/deadline.js` | Leave-time formula and status states |
| `js/countdown.js` | Timestamp-driven countdown |
| `js/monitor.js` | Disruption polling and change explanations |
| `js/notify.js` | Reminders, calendar fallback |
| `js/prefs.js` | Preferences, saved destinations, cached result |
| `js/ui.js`, `js/app.js` | Interface components and controller |
| `js/mock.js` | Synthetic network for tests and `?mock=1` only |
| `worker/` | Cloudflare Worker proxy |

## Coverage and limitations
- London only: Underground, Overground, Elizabeth line, DLR, Trams, National Rail inside the TfL network
  (zones 1–9); buses and night buses as alternatives. Powered by TfL Open Data.
- Times are timetable data unless marked **Live**. National Rail legs have no live cancellation data yet.
- Reminders fire only while the app is open; calendar alarms work when closed but don't update.
- Crowd allowances in Event Mode are your own estimate.
- Connections and arrival are never guaranteed.

## Roadmap (London only)
1. **Core** — done in 0.1 (pending live validation).
2. **Journey intelligence** — station comparison, alternatives, monitoring, Event Mode, pace, night buses: done in 0.1.
3. **Convenience** — reminders, saved destinations, sharing, accessibility, PWA, offline: done in 0.1 within web limits.
4. **Next** — live validation against tfl.gov.uk; Darwin live status for National Rail legs inside London;
   Web Push via the Worker for background reminders; native iOS app with Live Activities and Apple Watch.

## Device support

- **iPhone:** iOS 15.4 or later, in Safari or added to the Home Screen. Background alerts need iOS 16.4+ and the Home Screen app.
- **Android:** current Chrome, Samsung Internet, Edge or Firefox. Install from the browser menu ("Add to Home screen" or "Install app").
- Layouts are checked from 320 px wide (iPhone SE, small Androids, large system text) up to 480 px, in portrait and landscape.
