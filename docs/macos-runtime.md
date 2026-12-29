# React Native macOS 0.83.2 in Spark

Use the template pins, including React Native 0.83.10. Update direct dependencies and
overrides together. Reinstall and rebuild the native app and Runner. An app with a
0.83.0 patch must reconcile it against the new sources before changing the filename.
Spark layers the [exact-version fixes](../patches/fixes/react-native-macos@0.83.2.patch)
with the [config plugin edits](../packages/config-plugin/macos-dependencies.cjs).
The latter also run when reusing a generated project. Avoid a second postinstall
implementation of surface startup.

## Potential upstream changes

Each row is independent. Remove a workaround only after inspecting the actual
package Spark pins, rebuilding without that hunk and passing the corresponding check.
A merged PR alone does not establish availability on a stable branch.

| Area | Where to contribute | Regression check |
| --- | --- | --- |
| Clipping | New RN macOS follow-up to [#2748](https://github.com/microsoft/react-native-macos/pull/2748). Remove the remaining synthesized property on RCTUIView so AppKit receives the request. | Toggle overflow, exercise shadow containers, clipped rounded children, outlying glyphs, transforms and recycling. Count offscreen draws separately from frame gaps. |
| Timers | New RN macOS fix for the inverted hidden check and missing hide and unhide observers. | Visible and hidden startup, hide and show repeatedly, deactivate without hiding, reload and invalidate. Check intervals, animation frames and idle CPU. |
| Clear backgrounds | Port [RN core #59207](https://github.com/react/react-native/pull/59207) to RN macOS. Compare native color identity to avoid resolving dynamic colors against one appearance. | Compare pixels for plain, nested, opaque, translucent, dynamic and selected text, inline attachments and truncation in both appearances. |
| Dimensions | Request a stable backport of [#3142](https://github.com/microsoft/react-native-macos/pull/3142) and follow [#3244](https://github.com/microsoft/react-native-macos/pull/3244). Spark also refreshes on key-window changes and removes the observers on invalidation. | Resize, switch windows, open alerts, panels and sheets, hide and restore. Compare content bounds and initial dimensions. Retain the host's initial size only while the early path needs it. |
| Scroll preparation | Consider a separate RN macOS PR after varying speed, viewport, refresh rate, nesting and trackpad momentum. | Verify prepared bounds, CPU, memory, blanks and intervals over 25 ms. Avoid universal thresholds based on one chat. |
| Early attachment | Discuss a host-controlled preparation API with RN macOS if additional apps benefit. Keep module selection and window policy in Spark. | Verify single attachment, cancelled starts, close before bundle load, reload, failed bundles, restored windows and multiple roots. Measure first window and first content separately on warm and fresh launches. |
| Paragraph cache | Recheck after [RN core #59155](https://github.com/react/react-native/pull/59155) and [#60891](https://github.com/react/react-native/pull/60891). Propose only with incremental savings. | Exercise font, scale, content, appearance and size changes, recycling and long transcripts. Compare retained memory. |
| Responsive scrolling | Discuss per-view control with RN macOS. Evaluate wheel sequencing separately from Legend List’s release refill. | Test 60 and 120 Hz, interrupted gestures, cancellation, momentum, reversals, nested lists, lost focus and restoration of process-wide mouse coalescing. |
| Fabric commits | Reproduce lost layout events after a commit retry in RN core. Evaluate deferred setNativeProps mounting separately. | Run the competing commit test, check duplicate events and verify layout effects before presentation. |

The 0.83.2 package includes native-props locking from [#3178](https://github.com/microsoft/react-native-macos/pull/3178)
and accessibility state from [#3190](https://github.com/microsoft/react-native-macos/pull/3190).
Spark keeps its separate VoiceOver press and tab handling. [#3242](https://github.com/microsoft/react-native-macos/pull/3242)
adds indicator methods on the legacy scroll view. Fabric still copies content insets
into indicator insets, so its separate correction remains.

## Opt-in comparisons

Pass arguments directly to a rebuilt standalone macOS executable. Omit all
arguments for the control. Run each pair in both orders, with the same bundle,
display, data and launch path. These are internal experiments, not supported API.

- `-SparkPrepareScrollContent 1` prepares up to 300 points above and below the
  viewport when less than 60 points remain. This affects vertical Fabric scrollers.
- `-SparkEarlyStart 1` prepares the root while the window is created. Use a fixed
  initial size. Debug, threaded runtimes, test driver, safe mode, windowless,
  autosave and frame restoration use ordinary startup.
- `-SparkCacheParagraphs 1` retains the drawing graph of each nonselectable,
  unlimited-line paragraph until a props, state, layout or recycling update.
- `-SparkMainThreadScroll 1` disables responsive scrolling across Fabric scroll
  views. Use it alone as the main-thread control.
- `-SparkPaceScrollViews 1` includes main-thread scrolling and paces precise
  vertical gestures in ordinary Fabric ScrollViews. It requires no list package.
  Add `-SparkKeepCoalescing 1` to isolate the queue. See [results](#ordinary-scrollviews).
- For [synchronous Legend List](#legend-list), pacing is automatic. Use
  `-SparkDisableListPacing 1` without any other switches for a control.

A native TextKit probe on an M4 drew a two-line string with emoji 10,000 times
into a bitmap, then repeated in reverse order. Stock clear attributes took
212 and 202 ms, omitting the attribute took 79 and 79 ms, and skipping the
drawing call took 75 and 75 ms. The bitmaps matched. This isolates repeated
drawing on one layout graph. It does not measure application scroll performance.

## Verification on the 0.83.2 pin

The arm64 Kitchen Sink Release passed its file-stream report. An isolated copy
with a Hermes probe mounted 120 mixed plain and highlighted rows. With frame
restoration off, the control and the four runtime switches together reported
1000 × 668 for initial dimensions, layout and final dimensions. Both delivered
interval and animation callbacks and scrolled to 1400 points. This exercises
programmatic scrolling. Physical wheel pacing, multiwindow restoration and
cross-display performance still need dedicated runs before enabling defaults.


## Ordinary ScrollViews

In a rebuilt app, pass `-SparkPaceScrollViews 1` to the executable. Omit it
to restore AppKit behavior. The older `-SparkPacedScroll 1` spelling enables the same queue.
Replace any older adapter patch before testing. Never run two wheel queues.
The first event follows the usual responder chain. If a second delta arrives
before AppKit proposes a clip position, Spark queues it until the proposal
or a one-refresh timeout. A local monitor avoids overriding `scrollWheel:`,
which can change AppKit delivery even when it only forwards the event.

This experiment temporarily disables **process-wide** mouse coalescing.
It restores the previous policy on gesture end, cancellation, momentum,
window resignation, detachment or 125 ms of inactivity. With the global flag, main-thread delivery
applies across Fabric scroll views, even when the queue does not engage.

### Release measurements

The arm64 Kitchen Sink probe on an M4 used a plain React Native ScrollView with 620
53-point rows, two Text labels per row and an onScroll handler. A 60 Hz
display capture counted changes in the scrolling region during input. Each
mode ran eight 1.5-second gestures in two passes with reversed order, alternating
7,200 points/s down and 6,000 up. A regular timer targeted 1 and 8.33 ms
before refresh, a stricter timer 0.4 and 8.33 ms. Gaps count consecutive
changed frames within a gesture. They exclude onset and the momentum tail.

| Mode | Moving FPS | Gaps over 25 ms | CPU (one core) |
| --- | ---: | ---: | ---: |
| AppKit default | 48.33 | 106 | 38.43% |
| Main thread | 49.33 | 105 | 38.12% |
| Main thread and queue, normal coalescing | 51.17 | 85 | 37.95% |
| Full pacing | 58.08 | 2 | 39.96% |

All 106 default gaps came from the two timings closest to refresh. At the
8.33 ms timings AppKit already avoided long gaps. Total absolute onScroll
travel including momentum averaged 47,330 points stock and 47,630 paced.
Full pacing executed about 25% more instructions during input. These tests
use synthetic events and measure visible motion, not physical input latency.

For the nested check, post through the system event stream. Prime the inner
view, wait 950 ms, send a 120 Hz gesture with momentum and a cancelled
reversal, then scroll the outer view. In two opposite orders the inner view
ended at 911 and 908 points stock, 907.5 and 904 on the main thread, and
893 and 933 paced. Both views moved in every run. Posting the 120 Hz
sequence directly to the process instead left **all three** near 235 points
after settling. Mixing those input paths with a shorter pause gave inconsistent
results. These endpoints cannot establish exact delta preservation.

Keep general ScrollView pacing opt-in. Before proposing a general RN macOS change, test physical
trackpad momentum, interrupted gestures, nested edge handoff, custom wheel
responders, simultaneous windows and variable refresh. Recheck the cost at
ordinary speeds and isolate whether disabling coalescing alone suffices.
Retire the patch when stock scrolling matches the difficult timings without
a process-wide policy change.

## Legend List

On macOS, Spark enables pacing when the synchronous adapter attaches to a
standard Fabric ScrollView. Rebuild with the matching
[List 4.0.0-next.11](../patches/fixes/@legendapp+list@4.0.0-next.11.patch) and
[adapter 0.2.3](../patches/fixes/@legendapp+list-synchronous-scroll@0.2.3.patch)
fixes and use `synchronous={synchronousScroll}`. Spark applies these fixes
by package version. Remove older experimental copies from the app after
reconciling any local edits. No launch flag is needed. Ordinary ScrollViews,
custom native subclasses and lists without the adapter retain their usual
scrolling behavior.

### What pacing does

On a 60 Hz display, the next frame is about 16.7 ms away. Suppose two
100-point movements arrive close together. AppKit can combine them so you
see a 200-point jump followed by a frame with no movement. Spark forwards
the first movement immediately and briefly queues the second until AppKit
proposes the first position. This gives the list a chance to display two
smaller steps. Spark uses the original input and never invents extra steps.
If no position arrives, for example at the top of a list, a one-refresh
timeout releases the queue.

AppKit chooses responsive scrolling by class. While attached, Spark changes
the exact Fabric scroll view to a subclass with no extra storage that opts
out of responsive scrolling. Detaching restores the original class. The
clip, document and notification observers stay in place. Mouse coalescing
is still a process-wide setting during a paced gesture.

Spark owns the wheel queue and mouse coalescing. The optional synchronous
adapter checks mounted rows, holds uncovered destinations and requests a
refill around the observed position before coasting. Legend List handles
that refill. The adapter can read the in-flight wheel and queued terminal
event through optional native selectors. It falls back to AppKit's current
event without Spark.

Acknowledge a clip proposal **before** deciding whether coverage permits the
move. Waiting until AppKit applied the move left 18 gaps over 25 ms in one
single-message pass and 47 in the early-release test. The revised code
acknowledges held proposals too and drains the queue asynchronously on the
main queue. The release check runs first.

### Matched Messages replay

We compared the original adapter against Spark pacing in isolated arm64
Release copies of Messages on an M4 at 60 Hz. Both used the same Hermes
bundle, synchronous scrolling, ordinary React Native Text and Messages'
RN macOS 0.83.0 runtime. The candidate relinked Spark's 0.83.2 scroll view
and the reduced adapter while preserving Messages' unrelated header changes.
The standalone adapter patch also compiled against the 0.2.3 source.
This isolates the pacing change from a full runtime upgrade.

Each item size ran twice in opposite app and timing orders. Each pass used
eight settled three-second gestures at 12,000 points/s, both directions at
the four timings above. The separate single-message stress pass advanced
the terminal event by 5 ms.

| Messages per item | Queue owner | Moving FPS | Gaps over 25 ms | Median onset | CPU |
| --- | --- | ---: | ---: | ---: | ---: |
| 1 | Original adapter | 59.17 | 2 | 45.20 ms | 32.19% |
| 1 | Spark | 59.21 | 0 | 45.08 ms | 32.14% |
| 6 | Original adapter | 59.23 | 0 | 45.25 ms | 32.11% |
| 6 | Spark | 59.25 | 0 | 45.42 ms | 32.02% |
| 1, early release | Original adapter | 59.12 | 1 | 45.57 ms | 32.30% |
| 1, early release | Spark | 59.17 | 0 | 45.54 ms | 31.99% |

Neither variant showed blank or low-ink samples during input or deceleration.
Neither paused across the early release. Treat these as comparable results,
with no demonstrated speed advantage. For an upstream proposal,
separate AppKit input handling from the adapter's coverage decisions.

### Default pacing check

With no pacing flags, the same Messages workload initially showed 170 gaps
over 25 ms in eight gestures when the list kept AppKit responsive scrolling.
With the dedicated subclass, the one-message list averaged 59.25 moving FPS
and zero long gaps across 16 gestures. Six messages per item averaged 59.21
with one long gap. The eight early-release gestures averaged 59.17 with
zero long gaps. Neither detector found uncovered content during input or
deceleration. These synthetic 60 Hz results do not cover physical trackpads
or adaptive refresh rates.
