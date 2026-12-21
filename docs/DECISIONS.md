# Technical decisions

**D1 — TfL Unified API is the only transport source.** London-only scope; TfL's planner covers every
supported network including National Rail inside London. Additional providers only where TfL has a gap
(none integrated yet; Darwin is the candidate for live NR status).

**D2 — Last train is found by searching, not by trusting the planner's last result.**
The planner has no "last journey" query. For a service night (ends 04:30) LastCall:
1. probes "depart now"; no rail result → missed-train flow;
2. probes ~02:30 and ~03:50; both return rail journeys → continuous overnight service, no countdown;
3. binary-searches the latest probe time that still returns a same-night rail journey (8-min resolution);
4. steps forward from the latest journey found until nothing later appears;
5. repeats a short focused search from up to 3 other nearby stations, with routed walks;
6. ranks by latest leave time.
A probe only counts journeys whose first train is within 90 min of the probe time, whose every leg departs
before the service night ends, and whose connections need less than 75 min wait — this is what rejects
"catch the last train, then wait at the interchange for the first train tomorrow".

**D3 — Connections are re-validated locally.** margin = next departure − previous arrival − interchange walking;
below 1 min the journey is not viable; under 3 min it is flagged "tight".

**D4 — Deadline formula.** leave = first departure − access walk − station access − buffer − event allowance.
Station access defaults to 0 because TfL walking legs route to the entrance and leg timings include platform
access; adding a fixed figure would double count. The buffer is never reduced automatically.

**D5 — Ranking.** Latest leave time wins. Within 3 min: fewer changes, then >200 m less walking, then larger
connection margin, then shorter journey.

**D6 — Walking uses TfL's own pedestrian router** (`mode=walking`, `routeBetweenEntrances=true`). Straight-line
×1.35 is used only when routing fails, and is labelled "approximate".

**D7 — Time handling.** Instants are epoch ms; TfL wall-clock strings are converted via `Europe/London`.
A "service night" runs to 04:30, so 00:30 Saturday belongs to Friday night. Tests run with the device zone set
to America/New_York to prove independence from the device zone.

**D8 — Countdown from timestamps.** Each tick recomputes from the clock and the absolute deadline; the tick
re-runs immediately on `visibilitychange`.

**D9 — Scheduled vs live.** Every transit leg shows "Scheduled" unless the first train is matched in TfL live
arrivals (±3 min), then "Live" with the live platform.

**D10 — Reminders are honest.** (v1.1: superseded in part by D15.) Web apps cannot fire scheduled notifications when closed (Notification Triggers
never shipped). In-app reminders follow the current deadline while open; an .ics calendar alarm is offered for
closed-app reminders, clearly marked as not updating. Reliable background alerts need a push backend or native app.

**D11 — No API responses in the service-worker cache.** Offline display uses the last result from
localStorage, always labelled "Cached — not live".

**D12 — Mock data only behind `?mock=1`**, with a permanent red banner and "Mock data" pill. Tests use the same
synthetic network. No mock path exists in normal operation.

**D13 — Cloudflare Worker optional.** Direct anonymous TfL calls work from GitHub Pages; the Worker adds a
server-side app key, an endpoint allow-list and edge caching.

**D14 — Privacy.** Location is requested only when planning, used once, not stored. Shared plans include station
names and times only.

**D15 — Background alerts via the Worker (v1.1).** Web Push with VAPID; the Worker generates and stores its own
key pair in KV, so there is no extra secret. The app sends `{leave, reminders, station, lines}`; a per-minute
cron sends due reminders (10-minute grace window, each once) and, every 5 minutes, an alert if a line on the
journey is closed, suspended or severely delayed. The Worker does not re-plan journeys, so a changed leave time
reaches the server only when the app is opened. Schedules expire 3 h after the leave time; 404/410 from a push
service removes the device. In-app system notifications are suppressed while push is on to avoid duplicates.

**D16 — Line status uses `/Line/{ids}/Status`** with an explicit list of 20 line ids rather than
`/Line/Mode/...`, so it works through the existing Worker allow-list.
