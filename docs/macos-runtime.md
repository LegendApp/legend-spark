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
| Responsive scrolling | Discuss per-view control with RN macOS. Keep wheel sequencing and release refill with Legend List. | Test 60 and 120 Hz, interrupted gestures, cancellation, momentum, reversals, nested lists, lost focus and restoration of process-wide mouse coalescing. |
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
  views. Test this separately from pacing. For the paired experiment, copy both
  [adapter and list patches](experiments/pacing/) into an isolated app's patches
  directory with the exact versions in their names, use synchronous scrolling,
  rebuild and add `-SparkPacedScroll 1`. Keep custom patches for these dependencies
  separate or merge them first. Remove both files and rebuild to retire the experiment.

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
