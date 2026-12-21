# LastCall — transport and routing data audit (London only)

Status: audited against TfL documentation and **verified against live api.tfl.gov.uk responses on 2026-12-21**
(anonymous access). Findings that changed the code are listed under "Live findings".

## Summary

| Need | Source | Supports it? | Notes |
|---|---|---|---|
| Station search / autocomplete | TfL `StopPoint/Search/{q}` | Yes | Filter by `modes`; returns `icsId`, zone, modes. London data area only. |
| Nearby stations | TfL `StopPoint?lat&lon&radius&stopTypes` | Yes | Straight-line distance only; walking is routed separately. |
| Multi-leg journey planning | TfL `Journey/JourneyResults/{from}/to/{to}` | Yes | Accepts `lat,lon` origins; covers Tube, Overground, Elizabeth line, DLR, Trams, National Rail in London, buses. |
| "Last train" query | — | **No direct query** | LastCall searches the service night itself (see DECISIONS.md D2). |
| Walking distance/time | TfL Journey Planner, `mode=walking`, `routeBetweenEntrances=true`, `walkingSpeed=Slow/Average/Fast` | Yes | Street-routed with distance and step-by-step instructions. No extra provider needed. |
| Interchange times | TfL planner walking legs between transit legs | Yes | LastCall re-validates every connection margin. |
| Planned engineering works | TfL planner timetables + `plannedWorks` on legs + Line Status | Yes | Planner uses the timetable valid for the date queried. |
| Suspensions / closures / delays | TfL `Line/{ids}/Status` | Yes (TfL modes) | Severity codes mapped to block / warn. |
| Live departures | TfL `StopPoint/{id}/Arrivals` | Partly | Tube, DLR, Overground, Elizabeth line, Trams. Predictions cover roughly the next 30 min. |
| National Rail live cancellations | TfL | **Limited** | National Rail legs are timetable-based and labelled "Scheduled". Darwin (Rail Data Marketplace) would add live NR data; not integrated. |
| Step-free access | TfL planner `accessibilityPreference` + leg `isStepFree` | Partly | LastCall warns when a leg's step-free status is unknown. |
| Crowd levels (football, concerts) | — | No | Event Mode uses a user-chosen allowance, not a prediction. |
| Night bus alternatives | TfL planner with `mode=bus` | Yes | Night routes identified by `N` prefix. |
| Venue / address / postcode lookup | TfL planner disambiguation (300 response) | Yes | Avoids a separate geocoder. |
| Bank holidays | GOV.UK list (static table in `time.js`) | Context only | Timetable choice is TfL's; the table only labels the night. |

## TfL Unified API
- **Access**: free. Anonymous calls work with a lower rate limit; a free app key from the TfL API portal raises it (500 requests/min at time of writing — confirm on the portal).
- **Licence**: TfL open data terms; attribution "Powered by TfL Open Data" required (shown in Settings → Coverage).
- **CORS**: TfL serves CORS headers, so GitHub Pages can call it directly (anonymous). The Worker in `worker/` keeps the key server-side and edge-caches.
- **Times**: Journey Planner returns London wall-clock strings without offset; LastCall converts via `Europe/London` (`js/time.js`).

### Journey Planner parameters LastCall uses
`date`, `time`, `timeIs=Departing`, `mode`, `journeyPreference=LeastTime`, `walkingSpeed`,
`accessibilityPreference=StepFreeToPlatform` (when step-free is on), `maxWalkingMinutes`, `nationalSearch=false`,
`routeBetweenEntrances=true`, `useRealTimeLiveArrivals=true`.

### Request budget per plan
1 "now" probe + 2 overnight probes + ~6 binary-search probes + ≤4 refinement steps
+ per nearby station (≤3): 1 walking route + ≤3 probes, + 1 line status + 1 arrivals.
Typical: 15–25 requests. Monitoring: 1 line-status call/min and 1 re-plan per 3 min while visible.
With anonymous access this is close to the limit for heavy use — deploy the Worker with a key for production.

## National Rail data (Rail Data Marketplace / Darwin)
- Free with registration; live departures, cancellations, platforms.
- Not a journey planner; would only enrich NR legs with live status.
- Not integrated in v0.1: TfL's planner already covers NR timetables inside London, and the brief limits extra providers to gaps TfL cannot fill. Recommended next integration if NR-heavy routes (e.g. Southeastern, Southern, c2c) show discrepancies.

## Pedestrian routing alternatives (not used)
| Provider | Cost | Why not |
|---|---|---|
| OpenRouteService | Free tier (key, daily quota) | Needs a key (→ Worker), duplicates TfL walking, no station-entrance awareness. |
| Google Routes API | Paid per request | Cost; duplicates TfL. |
| TfL walking (chosen) | Free | Station-entrance aware, same source as the rail legs, supports pace. |

## Live findings (2026-12-21)
| Finding | Effect on LastCall |
|---|---|
| Interchanges are **not** walking legs; TfL puts `interChangeDuration` + `interChangePosition: "AFTER"` on the leg before the change | Connection check reads this field. A journey TfL planned with 0 min spare is accepted (TfL's figure is already the minimum) and flagged "tight". |
| Access walking legs carry `interChangePosition: "IDEST"` with the entrance-to-platform time (e.g. 5 min at Covent Garden) inside the leg duration | Displayed as "incl. N min inside the station"; not added again (no double count). |
| Station-origin queries include the entrance→platform leg; walking-only queries end at the entrance | Alternative-station walk = street walk + TfL's in-station leg; no double count. |
| `searchCriteria.timeAdjustments.latest` returned `03:00` next day — a generic window, not the last service | Confirms D2: LastCall searches the night itself. |
| No `isStepFree` on legs; `obstacles` lists STAIRS / ESCALATOR / LIFT / RAMP | Stairs/escalators → "not step-free"; otherwise reported as unconfirmed. |
| `StopPoint/Search` can return non-London stations (e.g. Filton Abbey Wood, Bristol) | Results without a fare zone are kept only inside the London box. |
| TfL serves `Access-Control-Allow-Origin: *` | GitHub Pages can call TfL directly. |
| Anonymous latency ≈ 0.5–1.4 s per planner call | Search probes run 3 at a time; a full plan takes ~12–30 s anonymously. |

### Live scenario results (engine via `tests/live/live-check.mjs`)
| Scenario | Result | Requests / time |
|---|---|---|
| Mon 21 Dec, Covent Garden → Harrow-on-the-Hill | Leave 00:04 via Charing Cross (Bakerloo 00:29 → Metropolitan 00:43, arr 01:09). Found by the nearby-station search; the location-only search returned Covent Garden 00:24 (2 changes, 1 min spare), offered as "Stay out longer" | 22 / 12 s |
| Fri 8 Jan 2027, Covent Garden → Cockfosters | `overnight` (Night Tube Piccadilly), no countdown | 3 / 1.6 s |
| Christmas Day 2026, 20:00 | `missed` (no rail service) | 3 / 1.4 s |
| Wed 6 Jan 2027, London Bridge → Orpington | Last Southeastern 00:59, arr 01:30 | 19 / 15 s |
| Wed 6 Jan 2027, Tottenham Court Road → Abbey Wood | Central → DLR → Southeastern 01:20 (47 min wait) beats the last Elizabeth line 00:04; long wait now flagged and penalised in "Most reliable" | 21 / 30 s |

These come from the same planning engine as the tfl.gov.uk Journey Planner. The tfl.gov.uk website itself was not
reachable from the build sandbox, so a side-by-side check against the website is still to do.

## Still to do
1. Side-by-side check of the scenarios above on tfl.gov.uk with matching date, time and preferences.
2. A planned-closure weekend from TfL's planned works list.
3. Live `Arrivals` matching for the "Live" badge (only testable within ~30 min of a departure).
4. Register a free TfL app key and deploy the Worker before public launch (anonymous limits are low).
