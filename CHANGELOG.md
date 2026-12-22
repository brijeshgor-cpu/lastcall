# Changelog

## v1.15.3 — iOS app: LastCall Plus (website features unchanged)
- In the iOS app, **LastCall Plus** costs £1.99 once, with a free 7-day trial (a free in-app purchase, so the trial follows the Apple Account). Purchases are checked on the phone with StoreKit 2 (`@capgo/native-purchases`).
  - **Plus:** Remind me, up to 3 home stations, quicker-route warnings.
  - **Free forever:** last-train time, journey, line status, I'm leaving now.
- The Plus screen opens from Remind me, from "Add another home station", from the quicker-route teaser, and from Settings → LastCall Plus. It has Restore purchases, Privacy and Terms of Use links.
- Without Plus, only the main home station is planned; the others are kept for when Plus is on.
- The website keeps every feature.
## v1.15.2
- Offline: LastCall now clears only its own older caches (`lastcall-…`) when it updates. It no longer deletes the offline copies of other BG Studios apps on the same site. Journeys, reminders and settings are untouched.

## iOS app groundwork (website unchanged, still v1.15.1)
- `ios/` is a Capacitor iOS project that wraps the same web app. Bundle ID `io.github.brijeshgorcpu.lastcall`; app icon and launch screen are generated from `icons/` (`node scripts/ios-assets.cjs`).
- In the iOS app, **Remind me** schedules notifications on the phone, so they arrive with the app closed and with no signal. **I'm leaving now** and Cancel remove them. Network requests use native HTTP, and no service worker is used.
- `privacy.html` and `support.html` are published for the App Store listing.
- GitHub Actions `iOS build`: pushes to the iOS files run an unsigned compile check. Running it by hand signs the app with the App Store Connect API key and uploads to TestFlight.

## v1.15.1
- "Where are you?" search: train stations now show a green train icon, a bold name and their networks (Tube, Overground, Elizabeth, DLR, Tram, Rail). Bus stops show a bus icon and "Bus stop"; other places show a pin.
- Train stations are listed first; otherwise TfL's order is kept.

## v1.15.0
- The journey screen has two clear choices: **Remind me** and **I'm leaving now**.
- **Remind me** books the alerts (15, 5 and 0 min before leave-by) for this plan only. The button then shows "Reminders on"; tap it to change the times or turn them off. Planning a new journey starts with no reminders.
- **I'm leaving now** cancels any reminders.
  - More than 10 min before your leave-by time: it finds the next train from now and shows the countdown to that train, with a line saying the last train is still there if your plans change. Back returns to the last-train plan.
  - Within 10 min: it follows the last-train plan, as before.
- When the leave-by time is more than an hour away, the journey screen shows the time ("Leave by 23:45, in 2 h 14 min") instead of a long countdown.
- Remind me is hidden when there are under 5 minutes to go.
- On narrow phones the buttons read "On" and "Leaving now".

## v1.14.0
- Reminders now stay scheduled when you go back to the home screen. They are only replaced when you plan a new journey, or cancelled when you tap Cancel.
- The home screen shows "Reminders on: leave by HH:MM for Station" with View (reopen the plan) and Cancel. The note clears itself once the leave time has passed.
- In-app reminders keep firing while the app is open on the home screen.

## v1.13.0 — 2026-12-21

### Removed
- "Saved destinations" in Settings. Home is managed in Your places (tap "Places" on the home screen). Places you had saved as Work, Family and so on now appear with your recent places, so nothing is lost.

## v1.12.0 — 2026-12-21

### Changed
- The version number now sits at the bottom of the home screen ("LastCall v1.12.0 · Powered by TfL Open Data") instead of next to the logo.
- Removed "Data source (advanced)" from Settings. The app always uses the LastCall Worker, which keeps the TfL key off your phone.
- Removed the walk-to-your-door times for home stations (setup and Your places). With several home stations, LastCall still picks the one you can leave latest for; when two are within 5 min, the one that arrives sooner.

## v1.11.0 — 2026-12-21

### Added — more than one home station
- Home can be up to 3 stations (e.g. Canons Park and Edgware), each with your walk time from the station to your door. Set them in first-run setup or in Your places.
- One "Find my last train" plans to every home station and counts down to the one that lets you leave latest (if two are within 5 min, the one that gets you to your door sooner). With a set leave time, it picks the one that gets you to your door first. Trains all night on any of them beats a deadline.
- The journey screen says which station was picked, when you'll be home, and what the others would need (e.g. "Canons Park: leave by 00:08, home about 01:15").
- Lines at all your home stations are pre-picked in setup.

### Added — setup
- Page 1 starts with a short summary of what LastCall does.
- The last page explains how to add LastCall to your Home Screen, with steps for iPhone (Safari) and Android (Chrome); your phone's steps are open first. Hidden when LastCall is already installed.

## v1.10.0 — 2026-12-21

### Added — "Your quicker route ends soon"
- When trains run all night on your route (e.g. Friday and Saturday Night Tube), LastCall now checks whether the all-night route is clearly slower than the one you'd take now (10+ min and 20%+ longer). If it is, it finds the last departure on the quicker route using the same search as the last train.
- The overnight screen shows a card: leave-by time, lines, door-to-door time, and what the all-night route takes afterwards. "Count down to the quicker route" gives the usual countdown, reminders and Go mode for it, with a note on what's left if you miss it.
- Tested against live TfL data for a Friday night: Paddington to Stratford, the Elizabeth line's last train at 00:22 (about 35 min), then the Central line all night (about 45 min).

## v1.9.0 — 2026-12-21

### Added
- **First-run setup** for new installs: set Home, star your lines (lines at your home station are pre-picked from TfL), then turn on alerts. Skip is always available. Existing users don't see it; instead they're offered their most recent place as Home, once.
- **Pinned Home and "Your places".** Home is always the first chip. Tap "Places" or long-press a chip to change Home, make a recent place Home, swipe a recent away (or use the screen-reader Remove button), or clear all recents.
- **Screen stays on in Go mode** (Screen Wake Lock: iOS 16.4+, Android Chrome). A pill shows it's on; tap to let the screen sleep. Released when you leave Go mode, and taken back when you return to the app.
- **Full-screen "Leave now"** in the last 5 minutes before your leave-by time, on the countdown and Go screens: train, platform, direction and walk at a glance. Turns red once the leave-by time passes, showing how long you still have to make the train. "I'm on my way" opens Go mode.

### Accessibility
- VoiceOver/TalkBack read the countdown as one sentence at minute precision ("Leave in 14 minutes, by 23:45") instead of a number changing every second; the same for Go mode and the planned-train card.
- Line tiles are read as "Central line: Minor Delays. Opens details."
- "Leave now" is announced as an alert when it appears.

## v1.8.2 — 2026-12-21

### Changed — line status on the home screen
- Other lines with problems no longer scroll sideways. Your lines and problem lines share one compact grid, three across (two on very narrow phones), so all of them are visible at once: up to 9 (6 on small phones such as the iPhone SE), then "+N more".
- On shorter screens the greeting hides when other lines have problems, so the page still fits without scrolling.

### Added — line details
- Tap any line (your lines, problem lines) to see TfL's full explanation: each status, when it applies ("Now until 13:50" or "From Sat 10:00"), how many further periods are planned, and the complete TfL message. Add or remove the line from your lines from the same sheet.

## v1.8.1 — 2026-12-21

### Fixed — updates could mix old and new files
- **Cause:** GitHub Pages' CDN can serve the previous copy of a file for about 10 minutes after a release. The v1.7 service worker downloaded updates through that cache and refreshed stored files in the background, so a phone could end up with a mix of old and new files. Seen on the update to v1.8: the version number vanished (new page, old script), and the Find button shook (repeated reloads between versions).
- Updates now download every file with a version-specific address (`?v=1.8.1`) that bypasses the CDN and browser caches. The app checks that the files belong to the same release before switching, and otherwise keeps running the previous version until the next try.
- The running app only ever reads its own release's stored files and never overwrites them in the background.
- Automatic reloads after an update are limited to one a minute.
- The version next to the LastCall name is slightly darker, so it's easier to read.

## v1.8 — 2026-12-21

### Home screen
- **Lines with problems are named.** Under your lines, "Other lines with problems" lists every other disrupted line once, worst first (suspensions and closures before delays), as compact chips. A favourite line with a problem only appears in its tile, never twice. More than 3 extra problems show as "+N more", which opens All lines.
- **Condensed view:** with more than 4 favourite lines, only favourites with problems get tiles (up to 4). The rest fold into one line, e.g. "Central, Jubilee and 3 more: good service".
- **Recent** label in front of the destination chips, now limited to 3.
- **Fits on one screen without scrolling** on iPhone 13 mini, 16 and 16 Pro Max as Home Screen apps, and on Pixel 7, with typical line status. The heading is on one line, rows are slimmer, tiles are compact, and the update time sits next to "All lines". The version moved next to the LastCall name. On short screens (iPhone SE size) the heading hides, and the Find button stays pinned to the bottom of the screen.

## v1.7 — 2026-12-21

### Works with weak or no signal
- **Saved plans:** the latest plan for each of your last 6 destinations is kept on the phone, with its walking directions, timeline and chosen leave time.
- **Opening the app offline** shows the saved plan for your default or most recent destination, labelled "Saved plan", with when and where it was made.
- **Patchy signal** (the phone says online but TfL can't be reached, e.g. Underground or crowded venues): if a search fails, LastCall falls back to the saved plan for that destination instead of showing an error.
- A saved plan is only used while its train can still be caught. Older plans are never shown as current.
- **Reconnecting:** when the connection returns, and every minute while a saved plan is on screen, LastCall refreshes it from your current location and says "Back online".
- **Line status** is saved too. Offline, the home screen shows the last status, marked "saved HH:MM, not live", for up to 12 hours.
- **Instant start:** the app now opens from its stored copy straight away, instead of waiting for the network first, and refreshes in the background. A new version switches over at once on the home screen. Mid-journey it shows "A new version is ready" rather than interrupting.
- App icons are stored for offline use too.

### Fixed
- Opening the app offline with a saved plan hit a script error ("MIN_MS before initialization"), so the offline banner was missing.
- Countdowns of 10 hours or more ran outside the ring. Long countdowns now use a smaller font.

## v1.6 — 2026-12-21

### Phone compatibility (iPhone and Android)
- **Older iPhones:** replaced every `color-mix()` colour (iOS 16.2+ only) with fixed colours, and added `vh` fallbacks where `dvh` is used. Warnings, problem-line outlines and banners now render on iOS 15.4 and later.
- **Android back button and gesture** step back through LastCall's screens (leaving now → countdown → home) and close an open sheet first, instead of leaving the app. Swipe-back in Safari behaves the same way.
- **Android keyboard** resizes the page (`interactive-widget=resizes-content`), so it no longer covers the bottom bar or search results.
- **Touch:** every button is at least 44 px. The grey tap flash on Android and double-tap zoom delay are removed. iOS no longer enlarges text in landscape.
- **Small screens (320–374 px wide, or large system text):** tighter spacing, smaller line pills and buttons, so the route fits on one line. Station names in the fact tiles wrap to two lines instead of being cut off.
- **Landscape:** smaller ring, and the action bar no longer covers a third of a short screen. Content stays clear of the notch.
- Web app manifest: `id`, `lang`, `orientation`, `categories`, and theme and background colours matching the v1.2 design. Updated the light-mode browser bar colour.
- Tested on 12 device profiles (iPhone SE 1st and 3rd gen, 13 Mini, 15 in landscape, 16 Pro Max; Pixel 7 portrait and landscape, Galaxy S9+, A55, Z Fold 7 cover screen, Moto G4, and about 130% Android text size). No content overflowed and no script errors occurred.

## v1.5 — 2026-12-21

### Changed
- **Maximum walk to a station** is now set in minutes (5, 10, 15, 20 or 30; default 20) instead of distance. Each candidate station's routed walking time is checked against your limit. How far LastCall looks for stations follows your walking pace. Saved distance settings convert to the nearest option, e.g. 1.6 km becomes 20 min and 1.2 km becomes 15 min.

## v1.4 — 2026-12-21

### Changed
- **Step-by-step journey** is open by default and stays open when the journey refreshes.
- **Searching:** while you type a destination, the rest of the home screen hides, so the box and results sit at the top above the keyboard. The "Where are you?" sheet expands to full screen with the search box pinned at the top.
- Place results show the place name first, with the borough underneath, and plain labels ("Station or stop", "Place") instead of TfL's internal types.
- **Alerts on by default:** "Alerts while the app is open" starts on, including for existing installs. Background alerts turn on at the first tap on Find, the earliest point at which iOS allows the permission prompt. Turning them off, or declining the prompt, stops LastCall asking again.

### Fixed
- Tapping the search box in a sheet could close the sheet when the layout changed mid-tap.
- The × on sheets no longer shows a focus ring when a sheet opens.

## v1.3 — 2026-12-21

### Added — leave at a set time
- New **Leave** row on the home card. Choose "For the last train" (the default, as before) or "At a set time", using a time picker or the quick buttons (in 30 min, 1 h, 1½ h, 2 h).
- With a set time, LastCall finds the rail journeys you can catch leaving at that time with your safety buffer intact, and recommends the one that **arrives first**. Fewer changes and less walking break near-ties. The countdown runs to your chosen time and also says the latest you could leave for that train.
- Alternatives for a set time: Fewer changes, Less walking and Later train, each showing its arrival time.
- If no train gets you home from your chosen time, LastCall says so and shows your last train instead. If that has gone too, it shows night buses and the first train.
- Times are London time. A time that has already passed today means tomorrow, and the label says so.
- Uses 1–2 TfL requests, against about 20 for a last-train search.

## v1.2 — 2026-12-21

### Changed — redesigned interface
- **Countdown** now reads "Leave in 23 min · by 00:04" inside a ring that empties over the final hour and turns amber, then red. Hours show as "1 h 40 min"; seconds appear only in the last 2 minutes. Figures round down, so they never promise more time than there is.
- **Journey screen**: the route is a single row of line-coloured pills, followed by three key facts (Train, Walk, Arrive). The full timeline sits behind "Step-by-step journey". Reminder, Alternatives and "I'm leaving now" share a fixed bottom bar, and Refresh and Share moved to the top bar.
- **Home**: one From → To card, one-tap chips for saved and recent stations, and pinned lines shown as tiles with problem lines outlined.
- **Leaving now**: a large countdown on a card that turns amber or red when you're running late, a progress bar from leaving to the train, a next-train card with the live platform, and steps as a done/now/next checklist. Other departures are under "More departures".
- Matching light theme. Line pills pick dark or white text by contrast, so Circle, Jubilee and Waterloo & City stay readable.
- Mockup: `docs/mockups/redesign.png`.

## v1.1.1 — 2026-12-21

### Fixed
- A single slow TfL response could fail the whole plan with "Transport data is unavailable — check your internet connection". Requests now get 25 s and are retried once on timeouts, network errors and 5xx responses.
- A failed search step after the first one no longer sinks the plan. It is counted as "no train found", which can only make the deadline earlier, never later, and the result carries a note suggesting a refresh.
- Error messages now tell apart "you're offline", "TfL is slow" and "can't reach the data service".

## v1.1 — 2026-12-21
### Added
- **Line status** on the home screen for starred lines (or any lines with problems), and an All lines
  sheet covering every Tube, Elizabeth line, Overground, DLR and tram line with disruption details.
- **I'm leaving now** mode: countdown to the train, whether the walk still makes it, walking directions,
  journey steps and live departures from the planned platform (refreshed every 30 s).
- **First train tomorrow** on the missed-train screen.
- **Background alerts** (Web Push) sent by the Worker's per-minute cron, working with the app closed,
  plus an alert if a line on the journey is suspended or has severe delays. iPhone/iPad need the app
  on the Home Screen (iOS 16.4+). Leave times are only recalculated while the app is open.
### Worker
- New `/push/key`, `/push/schedule`, `/push/test` endpoints; KV binding `LASTCALL_KV`; cron `* * * * *`.
  VAPID keys are generated by the Worker and kept in KV (no secret to manage).

## v1.0 — 2026-12-21
First public release, live at https://brijeshgor-cpu.github.io/lastcall/.
- Version shown at the bottom of the app and in Settings.
- Home-screen app icon (train inside a countdown ring).

### Added
- API audit (docs/API_AUDIT.md) and technical decisions (docs/DECISIONS.md).
- TfL Unified API adapter with concurrency limit, caching, rate-limit and offline errors.
- Journey engine: service-night search for the last viable complete journey, connection validation,
  next-day-connection rejection, multi-station comparison with routed walks, live line status filtering,
  live first-train confirmation, overnight-service detection, night bus / mixed fallback.
- Deadline calculator and status states from the brief; countdown driven by timestamps.
- Mobile-first PWA: home, journey, alternatives, missed/overnight screens; settings; saved destinations;
  reminders (in-app + calendar); sharing; offline cached display; TfL line colours.
- Cloudflare Worker proxy (optional) keeping the TfL app key server-side.
- 24 engine tests on a labelled synthetic network.
### Changed
- Scope narrowed to London only; nationwide expansion removed from the roadmap.
### Fixed after live TfL verification
- Interchange time read from `interChangeDuration` (TfL does not send interchange walking legs).
- Accept 0-min-spare connections that TfL itself planned; flag <2 min as tight.
- Filter non-London stations out of station search.
- Step-free status from leg `obstacles`; long waits (≥20 min) flagged and penalised in reliability.
- Planner search runs 3 probes in parallel (21 s → 12 s for a typical plan).
- "Stay out longer" is now the absolute latest option; "Recommended" is the tie-broken pick.
### Deployed
- Cloudflare Worker `lastcall-tfl` (https://lastcall-tfl.fc27-fpl.workers.dev) is now the app's default data source; TfL key stored as a Worker secret.
### Known gaps
- Not yet compared side by side with the tfl.gov.uk website.
- National Rail legs are timetable-only (no live cancellations).
