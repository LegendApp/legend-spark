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
| Early attachment | Discuss a host-controlled preparation API with RN macOS if additional apps benefit. Keep module selection and window policy in Spark. | Verify single attachment, cancelled starts, close before bundle load, reload, failed bundles, restored windows and multiple roots. Measure first window and first content separately on warm and fresh launches. |
| Paragraph cache | Recheck after [RN core #59155](https://github.com/react/react-native/pull/59155) and [#60891](https://github.com/react/react-native/pull/60891). Propose only with incremental savings. | Exercise font, scale, content, appearance and size changes, recycling and long transcripts. Compare retained memory. |
| Responsive scrolling | Discuss per-view control with RN macOS. Evaluate wheel sequencing separately from Legend List’s release refill. | Test 60 and 120 Hz, interrupted gestures, cancellation, momentum, reversals, nested lists, lost focus and restoration of process-wide mouse coalescing. |
| Fabric commits | Reproduce lost layout events after a commit retry in RN core. Evaluate deferred setNativeProps mounting separately. | Run the competing commit test, check duplicate events and verify layout effects before presentation. |

The 0.83.2 package includes native-props locking from [#3178](https://github.com/microsoft/react-native-macos/pull/3178)
and accessibility state from [#3190](https://github.com/microsoft/react-native-macos/pull/3190).
Spark keeps its separate VoiceOver press and tab handling. [#3242](https://github.com/microsoft/react-native-macos/pull/3242)
adds indicator methods on the legacy scroll view. Fabric still copies content insets
into indicator insets, so its separate correction remains.

## Layout events after a commit retry

A native test using the React Native macOS 0.83.2 Release libraries mounted
five nested views with `onLayout`. A competing empty commit advanced the
revision during the first transaction. Both attempts used the same children.
Without contention all five views reached the event emitter. On retry, Yoga
had already cleared the new-layout flags of the four descendants, so only
the outer view reached the emitter. A single direct child did not reproduce it.

Spark retains the families of subscribed views laid out by failed attempts.
Before dispatch it resolves missing listeners in the winning tree, skipping
removed views and descendants of hidden views. The same native test delivered
all five candidates with this change. The test counted candidates at dispatch,
not JavaScript callback timing. It did not measure how often retries occur.

A synchronous measurement on mount can cover the initial viewport. Later
resizes and changes in child content still need event delivery. Verify this
case when updating the renderer before removing the fix.

## Opt-in comparisons

Pass arguments directly to a rebuilt standalone macOS executable. Omit all
arguments for the control. Run each pair in both orders, with the same bundle,
display, data and launch path. These are internal experiments, not supported API.

- `-SparkEarlyStart 1` prepares the root while the window is created. Use a fixed
  initial size. Debug, threaded runtimes, test driver, safe mode, windowless,
  autosave and frame restoration use ordinary startup.
- `-SparkCacheParagraphs 1` retains the drawing graph of each nonselectable,
  unlimited-line paragraph until a props, state, layout or recycling update.

A native TextKit probe on an M4 drew a two-line string with emoji 10,000 times
into a bitmap, then repeated in reverse order. Stock clear attributes took
212 and 202 ms, omitting the attribute took 79 and 79 ms, and skipping the
drawing call took 75 and 75 ms. The bitmaps matched. This isolates repeated
drawing on one layout graph. It does not measure application scroll performance.

### Standalone app measurements

The Kitchen Sink arm64 Release binary with a Hermes test bundle rendered 300
48-point text rows in a 1000 × 668 viewport. A JS animation callback scrolled
from 0 to 7200 points, back and down again over 4.8 seconds. Each launch enabled
one switch. CPU time includes startup. Compare within each host.

| Process CPU seconds | Control | Early start | Paragraph cache | Scroll preparation |
| --- | ---: | ---: | ---: | ---: |
| Big, left to right | 2.44 | 2.42 | 1.70 | 2.40 |
| Dev, right to left | 2.87 | 3.03 | 2.62 | 3.29 |

The first launch on each host included extra startup work. A reverse pass on Big
overlapped a build and was discarded. All runs delivered 287–289 JS frame
callbacks. These counts cannot establish display smoothness or blank areas.
Paragraph reuse saved CPU on both hosts. Scroll preparation showed no
consistent gain and was removed. Test on real wheel input before revisiting it.

With frame restoration off, a separate warmup on Dev followed by control,
early start, early start and control took 229, 193, 200 and 221 ms respectively
from process launch to JS receiving the first list layout. This does not measure
first visible content or a cold launch. Both remaining switches default to off.
These measurements used the existing native binary before the retry fix.

## Verification on the 0.83.2 pin

The arm64 Kitchen Sink Release passed its file-stream report. An isolated copy
with a Hermes probe mounted 120 mixed plain and highlighted rows. With frame
restoration off, the control and the then-current runtime switches together reported
1000 × 668 for initial dimensions, layout and final dimensions. Both delivered
interval and animation callbacks and scrolled to 1400 points. This exercises
programmatic scrolling. Physical wheel pacing, multiwindow restoration and
cross-display performance still need dedicated runs before enabling defaults.


## Earlier ordinary ScrollView experiment

Spark no longer changes React Native's general scroll view for pacing.
The following measurements used the former experimental build. Its global
pacing, main-thread and coalescing switches have been removed.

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

## Legend List

Pacing lives in the Legend List repository. Spark no longer patches List or
its synchronous adapter. Use builds of both packages that include macOS
pacing and the release refill, rebuild the native app and set
`synchronous={synchronousScroll}`. The original published List 4.0.0-next.11
and adapter 0.2.3 lack those changes. Remove any local copies of the old
patches when upgrading. To compare without pacing, launch the updated
adapter with `-LegendListDisablePacing 1`.

### What pacing does

On a 60 Hz display, the next frame is about 16.7 ms away. Suppose two
100-point movements arrive close together. AppKit can combine them so you
see a 200-point jump followed by a frame with no movement. The adapter forwards
the first movement immediately and briefly queues the second until AppKit
proposes the first position. This gives the list a chance to display two
smaller steps. The adapter uses the original input and never invents extra steps.
If no position arrives, for example at the top of a list, a one-refresh
timeout releases the queue.

AppKit chooses responsive scrolling by class. The adapter creates a subclass
of the standard Fabric scroll view with no extra storage. Only that subclass
opts out of responsive scrolling and checks clip proposals against mounted
rows. Attaching changes the class of the list's own scroll view. Detaching
restores the original class. The clip, document and observers stay in place.

The adapter installs one local wheel monitor while lists are attached and
removes it when the last one detaches. It passes through gestures over other
views. Disabling mouse coalescing during a paced gesture still affects the
whole process. The adapter restores the previous setting at release,
cancellation, momentum, focus loss, detachment or 125 ms of inactivity.

The adapter owns the queue, holds uncovered destinations and requests a
refill around the observed position before coasting. Legend List performs
the refill. The measurements below used earlier experimental builds.

Acknowledge a clip proposal **before** deciding whether coverage permits the
move. Waiting until AppKit applied the move left 18 gaps over 25 ms in one
single-message pass and 47 in the early-release test. The revised code
acknowledges held proposals too and drains the queue asynchronously on the
main queue. The release check runs first.

### Adapter-only replay

The control was Spark’s default list pacing from c1b8f9bd. The candidate
used the unmodified Fabric scroll view and moved pacing into the adapter.
Both arm64 Messages Release copies used the same Hermes bundle and RN macOS
0.83.0 runtime on a 60 Hz M4. The adapter retained the app's existing
header changes. The separate 0.2.3 package patch also compiled, and Spark
restored its installed RN macOS 0.83.2 scroll view to the original source.

We reversed app and timing order across two passes, with 16 gestures per
item size per build. A separate eight-gesture pass advanced the end event
by 5 ms. Onset measures the time from the first synthetic event to visible
motion. It cannot establish physical trackpad latency.

| Messages per item | Pacing | Moving FPS | Gaps over 25 ms | Median onset | CPU |
| --- | --- | ---: | ---: | ---: | ---: |
| 1 | Spark | 59.12 | 3 | 49.39 ms | 32.33% |
| 1 | Adapter | 59.19 | 0 | 50.10 ms | 32.19% |
| 6 | Spark | 59.15 | 2 | 45.13 ms | 32.14% |
| 6 | Adapter | 59.19 | 1 | 45.08 ms | 32.23% |
| 1, early release | Spark | 59.12 | 1 | 45.92 ms | 32.31% |
| 1, early release | Adapter | 59.08 | 2 | 46.01 ms | 32.06% |

Neither build showed blank frames or low-ink bands during input. Neither
paused across early release. After input, the detector flagged ten consecutive
sparse frames on the final six-message gesture in the adapter’s second pass.
The return image showed the end of the document at message 10,000. The
empty band tracked the measured displacement from rest to within one capture
pixel throughout those ten frames, peaking at 51 pixels before rebounding.
This is consistent with bottom overscroll. There were no other flags.

### Earlier comparison with pacing in Spark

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

### Earlier default pacing check

With no pacing flags, the same Messages workload initially showed 170 gaps
over 25 ms in eight gestures when the list kept AppKit responsive scrolling.
With the dedicated subclass, the one-message list averaged 59.25 moving FPS
and zero long gaps across 16 gestures. Six messages per item averaged 59.21
with one long gap. The eight early-release gestures averaged 59.17 with
zero long gaps. Neither detector found uncovered content during input or
deceleration. These synthetic 60 Hz results do not cover physical trackpads
or adaptive refresh rates.
