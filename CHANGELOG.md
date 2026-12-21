# Changelog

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
