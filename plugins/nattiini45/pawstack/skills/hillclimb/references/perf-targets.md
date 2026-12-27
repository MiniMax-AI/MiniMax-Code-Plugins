<!-- Adapted from sorrycc/skills (MIT), github.com/sorrycc/skills at 46dcafc, skills/go-faster (targets and method kept; the fixed speed-up goal dropped, the brief sets the bar). Licence notice: NOTICE.md in this skill's folder. -->
# Performance targets

Use these as the target half of hillclimb's stop predicate when the metric is how fast users feel the product. The brief sets the bar; no fixed speed-up goal replaces it. Judge every target at p99 and the worst realistic case, on the devices and networks the users have, never the mean on a fast dev machine.

## Paths to cover
Cold start or first load, every interaction, navigation, data loading, search, large inputs, and CPU and memory while idle. Pick the ones the owner's complaint touches; list the rest as not measured.

## Targets
| Path | Target |
|---|---|
| Input response | Every input shows a visible change within 100 ms. Work over 1 s shows progress; over 10 s shows progress and a way to cancel. |
| Frames | Scrolling, typing and animation keep up with the display: 16.7 ms per frame at 60 Hz, 8.33 ms at 120 Hz. No main-thread or UI-thread task runs longer than one frame; move I/O, parsing and heavy work off it, or split it. |
| Cold start | Launch or first load reaches a usable first screen loading only what that screen needs. |
| Layout shift | Content that loads or changes state never moves what is already on screen (web: CLS < 0.1). |
| Waits on slow sources | Optimistic UI for actions that usually succeed, stale-while-revalidate for data seen before, prefetch on intent, skeletons sized like the real content. |
| Incremental work | An update costs time in proportion to what changed, not to the whole document, list or dataset. Long lists render only the visible rows. |
| Bursty input | Debounce or throttle it, drop stale responses so no race leaves an old result on screen, and apply backpressure so streamed output never freezes the UI. |
| Scale | The worst realistic inputs (huge files, long lists, slow devices, slow networks) meet the same targets. |
| Idle | Nothing changes: no CPU work, no redraw, no polling. |

## Method
- Measure before changing anything. CPU: flame graphs. Memory: allocation tracking. Each resource (CPU, main thread, GPU, disk, network): utilisation, saturation and errors. Fix the biggest cost first.
- One benchmark or scripted trace per path you touch, run before and after enough times to compare statistically; report only significant changes, with the run count and spread. For an observation-level p99 target, check p99 over combined representative observations per workload (so intermittent stalls across runs are not hidden), while keeping the median and spread of run-level p99s for repeatability. Check the worst realistic workload separately.
- Add a check that fails when a number regresses, and show it failing once with a planted slowdown.
- Behaviour does not change: the tests near each change keep passing.
- Tuning cannot reach a target: change the design, or report the path's current p99 and the hard limit that stops it (display refresh, network round trip, device, OS, a third-party service).
- Web pages: `ui-route` (web-ui pack) routes to the Core Web Vitals guides.
