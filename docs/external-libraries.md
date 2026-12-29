# Integrated external libraries

The framework owns public contracts for capabilities it makes work across platforms. Their implementations can be framework modules, Expo modules, or community libraries. Library-specific APIs retain upstream ownership: prefer imports from the original package and use its documentation. Native setup, version pinning, prebuilt support and production pruning do not by themselves require a new JavaScript API.

The [clipboard, secure-storage, and linking adapters](expo-api-adapters.md) implement the first small shared contracts. The larger [universal API plan](universal-api-plan.md) remains deferred. Neither direction implies reexporting every dependency.

## Public contracts and replaceable implementations

The agreed direction is one application codebase for web, mobile, and desktop, with a curated framework API. Expo provides familiar contracts where their semantics fit. Framework-owned desktop capabilities and explicit platform extensions remain useful alongside those shared contracts.

- Keep implementations behind capability-level platform adapters. Do not expose the native bridge or backend-specific objects as part of a backend-independent contract.
- Document the supported methods, options, results, errors, lifecycle, and platform limitations. Similar method names alone do not establish compatibility with a complete Expo module.
- Own the shared type contract and verify observable behavior. Narrow upstream reexports are acceptable where they satisfy that contract; they must not accidentally expand the promise when an upstream package changes.
- Keep dependencies modular and platform imports safe. Using one capability must not require every optional module or evaluate another platform's native code.
- Retain direct upstream imports for library-specific functionality, including React Native primitives, database APIs, and routing. Add a framework UI export only where it supplies a meaningful shared component contract.

Our own native implementation can supply a capability initially. As Expo or community support develops, replace it when the candidate meets the contract and improves functionality, reliability, maintenance, or dependency cost. Run the same acceptance cases against the replacement. Preserve specialized desktop behavior separately if the upstream library does not cover it. A backend swap must preserve application imports and promised behavior; otherwise it is an explicit API migration.

Eventually a library may be suitable enough that direct upstream imports become the recommendation. That requires a documented, gradual migration rather than silently removing the framework contract. Adoption or popularity alone is not a reason to replace a working backend.

## Migration paths

| Starting application | Intended path |
| --- | --- |
| Expo mobile app adding desktop | Keep supported upstream imports; adopt framework adapters for individual missing cross-platform capabilities. |
| Electron desktop app | Map native capabilities to framework APIs and adapt the UI/runtime deliberately. Do not promise Electron's process, preload, `webContents`, or general Node runtime compatibility. |
| Existing Electron desktop and React Native mobile apps | Share application logic through capability contracts incrementally. An Electron backend could support staged adoption, but none is implemented or committed to by this policy. |

The current individual capability packages remain the supported shared import locations. New umbrella names, universal starters, Router/window integration, and a broad UI catalog are deferred design work.

## External integrations

Our documentation provides a shared place to discover integrations, with attribution and the desktop-specific setup and limitations. Upstream documentation remains the reference for upstream APIs. Compatibility patches stay explicit and separate from framework behavior.

| Library | Upstream import | Desktop integration |
| --- | --- | --- |
| [Margelo Runtimes](https://github.com/margelo/react-native-runtimes) | `@react-native-runtimes/core` | Independent Hermes workers; SDK pins and macOS/Windows adapters; automatic Metro/host setup; prebuilt inclusion and production pruning. See [Runtimes](runtimes.md). |
| [React Native WebView](https://github.com/react-native-webview/react-native-webview) | `react-native-webview` | macOS WebKit and upstream Windows Fabric WebView2; pinned SDK version with explicit Windows fixes. See [WebView integration](desktop-api-expansion.md#webview-and-sqlite). |
| [OP-SQLite](https://github.com/OP-Engineering/op-sqlite) | `@op-engineering/op-sqlite` | Native SQLite; Windows RNW JSI adapter with Unicode paths and per-runtime installation state; macOS production selection. See [SQLite integration](desktop-api-expansion.md#webview-and-sqlite). |
| [VisionCamera](https://github.com/mrousavy/react-native-vision-camera) | `react-native-vision-camera` | App-owned dependency with automatic version-pinned macOS patches for VisionCamera, Nitro Image, and shared Nitro. See [Camera](camera.md). |
| [MMKV](https://github.com/mrousavy/react-native-mmkv) | `react-native-mmkv` | Install 4.3.2 in the app. Spark patches its macOS storage folder from `~/Documents/mmkv` to the app's namespaced Application Support folder; other versions build unpatched. |
| [Unistyles](https://github.com/jpudysz/react-native-unistyles) | `react-native-unistyles` | Install 3.6.0 in the app. Spark patches in an AppKit runtime: window size, backing scale, appearance (adaptive themes) and RTL; insets, status/navigation bars and the keyboard report zero. |
| [Quick Crypto](https://github.com/margelo/react-native-quick-crypto) | `react-native-quick-crypto` | Install 1.1.9 with `react-native-quick-base64` 3.0.1. Spark patches Quick Crypto's PBKDF2 `endian.h` include for macOS and adds macOS to Quick Base64's podspec. |
| [Nitro Fetch](https://github.com/margelo/react-native-nitro-fetch) | `react-native-nitro-fetch` | Install 1.9.0. Spark adds macOS to its podspec and runs its launch prefetch on `NSApplicationDidFinishLaunching`. Its peer range asks for Nitro 0.37.1; it runs on Spark's 0.37.0. |
| [Blur](https://github.com/Kureev/react-native-blur) | `@react-native-community/blur` | Install 4.4.1. Spark patches in AppKit `BlurView`/`VibrancyView` on `NSVisualEffectView` materials (`blurAmount` has no macOS equivalent; materials follow the window's active state; `VibrancyView` children mount inside the material, but React Native views don't opt into AppKit vibrancy, so they draw unblended) and declares the components in its codegen config instead of relying on React Native's deprecated source scan. |
| [Worklets Core](https://github.com/margelo/react-native-worklets-core) | `react-native-worklets-core` | Install 1.6.3. Spark adds macOS to its podspec; the native code is platform-neutral, and on the bridgeless host it reaches the runtime through React Native's deprecated `RCTBridgeProxy` interop. Its Babel plugin needs `@babel/plugin-transform-shorthand-properties`, `@babel/plugin-transform-arrow-functions`, `@babel/plugin-proposal-optional-chaining`, `@babel/plugin-proposal-nullish-coalescing-operator` and `@babel/plugin-transform-template-literals` installed, as on iOS; scope it to your worklet files if the app also uses Skia without Reanimated. |
| [FastImage](https://github.com/DylanVann/react-native-fast-image) | `react-native-fast-image` | Install 10.9.9. Its native view is UIKit only, so on macOS Spark adds a JavaScript stand-in on React Native's `Image`: sources, `objectFit`, `tintColor`, placeholders while loading, load events, `reload()` and `preload`. Its own caches, thumbhash/blurhash placeholders, transitions and cache APIs are not available on macOS. |
| [Release Profiler](https://github.com/margelo/react-native-release-profiler) | `react-native-release-profiler` | Install 0.4.5. Spark adds macOS to its podspec and writes traces to the app's namespaced Caches folder instead of the shared `~/Library/Caches`. |
| [Tracking Transparency](https://github.com/mrousavy/react-native-tracking-transparency) | `react-native-tracking-transparency` | Works on macOS without a patch: it reports `unavailable`. App Tracking Transparency is a no-op on the Mac (Apple's header: the status is always `not-determined` and requests never prompt), so there is nothing native to enable. |
| [Skia](https://github.com/Shopify/react-native-skia) | `@shopify/react-native-skia` | Supports macOS upstream (2.14.0 verified, with [fixes](#library-fixes)). Without Reanimated, keep other worklet Babel plugins (such as Worklets Core's) off Skia's sources: they read Skia's optional Reanimated proxy at load and the app never renders. |
| [Blurhash](https://github.com/mrousavy/react-native-blurhash) | `react-native-blurhash` | Install 2.1.3. Spark patches in an AppKit view (layer contents with `resizeMode` as contents gravity), the NSImage decoder and encoder, and the codegen component provider. |
| [Screen Corner Radius](https://github.com/mrousavy/react-native-screen-corner-radius) | `react-native-screen-corner-radius` | Install 0.2.3. Its native module is iOS only; Spark's patch makes the import report 0 instead of throwing where the module is missing. |
| [Nitro SQLite](https://github.com/margelo/react-native-nitro-sqlite) | `react-native-nitro-sqlite` | Supports macOS upstream (10.2.0 verified, no patch). Databases live in `~/Library/Application Support/<bundle id>`. Its SQLite symbols are prefixed, so it links beside Spark's OP-SQLite. |
| [App Logs](https://github.com/kirillzyusko/react-native-app-logs) | `react-native-app-logs` | Install 0.3.1. Spark adds macOS 14+ to its podspec and points macOS at its iOS bindings; it reads the app's own entries from OSLogStore. |
| [Nitro ZXing](https://github.com/margelo/react-native-vision-camera-zxing) | `react-native-nitro-zxing` | Install 0.3.1. Spark adds macOS to its podspec; it builds on Spark's patched VisionCamera 5 and Nitro Image (its peers; Spark pins them, so declare them only to import them directly), and scans still images (verified) and camera frames. |
| [Safe Area Context](https://github.com/AppAndFlow/react-native-safe-area-context) | `react-native-safe-area-context` | Supports macOS upstream (5.6.2, Expo SDK 55's pin, verified; no patch). Insets come from the provider view's `NSView.safeAreaInsets`: 0 in a standard window. |
| [Keep Awake](https://docs.expo.dev/versions/latest/sdk/keep-awake/) | `expo-keep-awake` | Declare 55.0.8 in the app. Upstream builds on macOS but does nothing there; Spark's patch holds a `ProcessInfo` activity that disables idle display and system sleep while activated. |
| [Screens](https://github.com/software-mansion/react-native-screens) | `react-native-screens` | Install 4.23.0. Its native containers are UIKit only; on macOS Spark points every component with a web version at that plain-view implementation, and keeps the iOS-only pod out of codegen. |
| [Reanimated](https://github.com/software-mansion/react-native-reanimated) | `react-native-reanimated`, `react-native-worklets` | Supports macOS upstream (4.2.1 and 0.7.4, Expo SDK 55's pins, verified; no patch). `babel-preset-expo` adds the worklets Babel plugin when `react-native-worklets` is installed. |
| [Gesture Handler](https://github.com/software-mansion/react-native-gesture-handler) | `react-native-gesture-handler` | Supports macOS upstream (2.30.0, Expo SDK 55's pin; no patch). Verified registration and mounting; pointer gestures were checked by hand only. |
| [React Navigation](https://reactnavigation.org) | `@react-navigation/native`, `@react-navigation/native-stack`, `@react-navigation/bottom-tabs` | Install 7.5.1 / 7.21.0 / 7.21.0 with Screens and Safe Area Context. Spark points native-stack at its JavaScript stack view on macOS, which draws headers; the native one relies on UIKit headers. |
| [Expo Crypto](https://docs.expo.dev/versions/latest/sdk/crypto/) | `expo-crypto` | Supports macOS upstream (55.0.19 verified; no patch). |
| [Expo Linear Gradient](https://docs.expo.dev/versions/latest/sdk/linear-gradient/) | `expo-linear-gradient` | Supports macOS upstream (55.0.18 verified; no patch). |
| [Expo Web Browser](https://docs.expo.dev/versions/latest/sdk/webbrowser/) | `expo-web-browser` | Declare 55.0.20 in the app. It opens pages in an in-app WebKit window on macOS upstream; Spark's patch makes `dismissBrowser` resolve `openBrowserAsync` with `dismiss`, as on iOS, instead of `cancel`. |
| [Expo Application](https://docs.expo.dev/versions/latest/sdk/application/) | `expo-application` | Declare 55.0.19 in the app. Spark adds macOS to its podspec; installation time comes from the app bundle (not `~/Documents`), the vendor ID is `null` and the release type `UNKNOWN`. |
| [Expo Device](https://docs.expo.dev/versions/latest/sdk/device/) | `expo-device` | Declare 55.0.21 in the app. Spark adds macOS answers: model ID from `hw.model`, `macOS` and its version, the computer name, desktop device type. `modelName` and `deviceYearClass` are `null`. |
| [Expo Localization](https://docs.expo.dev/versions/latest/sdk/localization/) | `expo-localization` | Declare 55.0.19 in the app. Spark adds macOS to its podspec and listens for time-zone changes in place of iOS's significant-time-change notification. |
| [Expo Haptics](https://docs.expo.dev/versions/latest/sdk/haptics/) | `expo-haptics` | Declare 55.0.18 in the app. Unpatched, every call rejects as unavailable on macOS; Spark's patch plays them through `NSHapticFeedbackManager` (felt on Force Touch trackpads). |
| [SVG](https://github.com/software-mansion/react-native-svg) | `react-native-svg` | Install 15.15.3. It targets macOS, but with React Native macOS 0.83 it neither compiled (a missing `RCTAssert` import) nor drew (component views update their layer, so AppKit skipped its `drawRect:`); Spark's patch fixes both. |
| [NetInfo](https://github.com/react-native-netinfo/react-native-netinfo) | `@react-native-community/netinfo` | Supports macOS upstream (11.5.2 verified; no patch). |
| [Expo Font](https://docs.expo.dev/versions/latest/sdk/font/) | `expo-font` | Declare 55.0.8 in the app. On macOS upstream didn't resolve font-family aliases (its swizzle is UIKit-only), so a font loaded as `material-community` fell back to the system font; Spark's patch resolves aliases through `NSFontManager`. |
| [Vector Icons](https://docs.expo.dev/guides/icons/) | `@expo/vector-icons` | Works on macOS (15.1.1) with Spark's expo-font patch; icon sets whose font family differs from their alias (Material Community Icons and others) need it. |
| [Drawer Layout](https://github.com/react-navigation/react-navigation/tree/main/packages/react-native-drawer-layout) | `react-native-drawer-layout` | JavaScript on Reanimated and Gesture Handler; works on macOS (4.2.12 verified). |
| [Bottom Sheet](https://github.com/gorhom/react-native-bottom-sheet) | `@gorhom/bottom-sheet` | JavaScript on Reanimated and Gesture Handler; works on macOS (5.2.14 verified). |
| [Expo Blur](https://docs.expo.dev/versions/latest/sdk/blur-view/) | `expo-blur` | Declare 55.0.18 in the app. Upstream is iOS, Android and web only; Spark's patch backs `BlurView` on macOS with `NSVisualEffectView`, mapping `tint` to a material and appearance and `intensity` to opacity. `blurReductionFactor` and `experimentalBlurMethod` are Android-only. |
| [Expo Clipboard](https://docs.expo.dev/versions/latest/sdk/clipboard/) | `expo-clipboard` | Declare 55.0.17 in the app. On macOS Spark redirects the original import to its clipboard backend: text/HTML and PNG images (base64 input, data URI plus dimensions on read). JPEG, image quality options, URL-specific calls, listeners and synchronous writes reject with `ERR_UNAVAILABLE`; `isPasteButtonAvailable` is false. |
| [Expo Image](https://docs.expo.dev/versions/latest/sdk/image/) | `expo-image` | Declare 55.0.11 in the app. Its native view is UIKit only, so on macOS Spark adds a JavaScript stand-in on React Native's `Image`: sources (the largest of several sizes), placeholders while loading, `contentFit`, `tintColor`, load events, `reloadAsync` and `Image.prefetch`. Its SDWebImage caches, blurhash, thumbhash and SF Symbol sources (these report `onError`), `contentPosition`, transitions, `useImage`/`Image.loadAsync` and hash generation are not available on macOS, and a tint fills the whole view rather than only the fitted image. |
| [Expo Symbols](https://docs.expo.dev/versions/latest/sdk/symbols/) | `expo-symbols` | Declare 55.0.9 in the app. Spark's patch draws `SymbolView` with AppKit's SF Symbols: names, sizes, weights, scales, tint, the monochrome, hierarchical, palette and multicolor types, and symbol effects. `NSImageView` only stretches, fits or draws at natural size, so `resizeMode` `scaleAspectFill` fits and the edge-aligned modes draw centered. |
| [Masked View](https://github.com/react-native-masked-view/masked-view) | `@react-native-masked-view/masked-view` | Declare 0.3.2 in the app. AppKit has no `maskView`, so Spark's patch keeps the mask element drawing in an invisible host and renders it into the children's layer mask once per display frame while the view is on screen; masks follow the mask element's alpha, including text and animated masks, at the cost of one offscreen render per frame. |
| [Graph](https://github.com/margelo/react-native-graph) | `react-native-graph` | Declare 1.4.0 in the app. Upstream builds its paths with Skia 1's mutable `SkPath`, which Skia 2 removed, so it threw on any platform with Spark's Skia; Spark's patch builds them with `Skia.PathBuilder`. Static and animated graphs, gradient fills and the pan gesture use the package's own code. |
| [Expo Glass Effect](https://docs.expo.dev/versions/latest/sdk/glass-effect/) | `expo-glass-effect` | Declare 55.0.11 in the app. Spark's patch hosts `GlassView` in AppKit's `NSGlassEffectView` and `GlassContainer` in `NSGlassEffectContainerView` on macOS 26 (earlier macOS shows the children without glass): regular and clear styles, `none`, tint, color scheme, corner radius (one radius; per-corner values use the largest) and container spacing. `isInteractive` and style animations have no AppKit equivalent. Spark's own `@legendapp/spark/ui/glass` covers the same view. |
| [Splash Screen](https://docs.expo.dev/versions/latest/sdk/splash-screen/) | `expo-splash-screen` | Works on macOS (55.0.25) without a patch: a desktop app has no launch splash, so `setOptions`, `preventAutoHideAsync`, `hide` and `hideAsync` resolve without effect. |
| [System UI](https://docs.expo.dev/versions/latest/sdk/system-ui/) | `expo-system-ui` | Declare 55.0.22 in the app. Spark's patch sets and reads the main window's background color on macOS (the app delegate's window, as on iOS); `null` restores the default window background. Other windows keep Spark's `backgroundColor` window option. |
| [Document Picker](https://docs.expo.dev/versions/latest/sdk/document-picker/) | `expo-document-picker` | Declare 55.0.17 in the app and exclude it from macOS autolinking (its native module has no macOS build). On macOS Spark redirects the import to an open panel: `getDocumentAsync` with `type`, `multiple` and `copyToCacheDirectory` returns Expo's `{ canceled, assets }` with name, `file://` URI, size, last-modified time and MIME type. Copies go to a `DocumentPicker` folder in the app's Caches (the default, as on iOS); `copyToCacheDirectory: false` returns the picked file's own URI. Common MIME types and `image/*`, `audio/*`, `video/*`, `text/*` map to extensions; other MIME types, `base64` and unknown options reject with `ERR_UNAVAILABLE`. |
| [Image Picker](https://docs.expo.dev/versions/latest/sdk/imagepicker/) | `expo-image-picker` | Declare 55.0.24 in the app. macOS has no photo library or camera picker, so Spark's patch picks image and movie files with an open panel (sheet on the key window): `mediaTypes`, `allowsMultipleSelection`, `selectionLimit` and `base64` apply, and assets carry the picked file's URI, size, dimensions, MIME type and video duration. The library permission is always granted; camera permission reports AVFoundation's status, and `launchCameraAsync` rejects as unavailable. Editing, quality, EXIF and video export options don't apply. |
| [Image Manipulator](https://docs.expo.dev/versions/latest/sdk/imagemanipulator/) | `expo-image-manipulator` | Declare 55.0.21 in the app. Spark's patch draws with CoreGraphics on macOS: resize, rotate, flip, crop and saving as JPEG, PNG or WebP (with base64) work, EXIF orientation is applied on load, and saved files go to a per-app folder in Caches. Photo library (`ph://`) sources are iOS only. |
| [Location](https://docs.expo.dev/versions/latest/sdk/location/) | `expo-location` | Declare 55.1.15 in the app and add `NSLocationWhenInUseUsageDescription` to the macOS Info.plist before requesting permission; without it, permission reports denied. Spark's patch builds it for macOS's CoreLocation: permissions, Location Services and provider status, current and watched positions, and geocoding. Macs have no compass, so heading rejects; background-only options (`activityType`, `pausesUpdatesAutomatically`, the background indicator) have no macOS equivalent, and macOS reports only "always" authorization. |
| [Date Time Picker](https://github.com/react-native-datetimepicker/datetimepicker) | `@react-native-community/datetimepicker` | Install 9.2.2. Spark's patch hosts the picker in AppKit's `NSDatePicker`: date, time and date-and-time modes, `display="inline"` as a calendar and clock, minimum and maximum dates, locale, time zone, text color, theme variant and `disabled`. Countdown mode shows a time picker; spinner and compact show the stepper field; `minuteInterval`, `accentColor` and `onDismiss` have no macOS equivalent. |
| [Keyboard Controller](https://github.com/kirillzyusko/react-native-keyboard-controller) | `react-native-keyboard-controller` | Install 1.22.9. Its native module is iOS and Android only and threw at import on macOS; Spark's patch selects the package's own web bindings there, so its components and hooks render and report the keyboard hidden. A Mac has no software keyboard to avoid, so keyboard events never fire. |
| [Sentry](https://docs.sentry.io/platforms/react-native/) | `@sentry/react-native` | Declare 8.32.0 in the app. Its native module and sentry-cocoa build for macOS; Spark's patch keeps the session replay mask views as plain containers there, because codegen still registers them and a missing class aborted the app at launch. Errors carry native macOS device and OS context; session replay is iOS only. |
| [Expo Router](https://docs.expo.dev/router/introduction/) | `expo-router` | Works on macOS (55.0.18) without a patch: file-based routes, `Stack`, dynamic segments, search params and `Link` run on React Navigation and Spark's react-native-screens patch. Its native module (native tabs, toolbar, link previews, `expo-router/head`) is iOS only. Wrap layouts in React Navigation's `ThemeProvider` to follow the app's appearance. |

The `/webview` export owns its source, props, events and ref types. Its adapter currently delegates to React Native WebView; applications needing the complete upstream surface can import that package directly. Spark does not forward arbitrary backend props. The `/sqlite` adapter owns `Database`, `SqlExecutor`, row/value and mutation result types. It adds project-scoped storage, queued queries, transaction lifetime and safe numeric/blob conversion; OP-SQLite objects do not cross its public boundary. Specialized OP-SQLite features remain direct upstream integrations. Neither adapter is a template for wrapping new libraries automatically.

Applications should declare libraries they import directly as dependencies and retain the SDK's tested version overrides. The SDK prebuilt profile declares Runtimes; the minimal Windows starter does not require optional libraries. Installed native code is available in prebuilt/dev builds; production selection follows reachable imports and required native dependencies. Check each integration page for its validated platforms and limitations.

Windows also supplies an adapter for `react-native-nitro-modules` 0.37.0. It installs
the portable Nitro C++ runtime and registry through RNW JSI. A library with only
Swift/Kotlin implementations still needs a Windows implementation and native project;
Nitro support does not automatically port every Nitro library.

Windows external-library integrations are implemented in source, with native build
and runtime behavior not yet verified on x64 and ARM64. The platform runner covers Nitro
object identity and buffers, SQLite persistence and transactions, WebView HTML/URL
loading and messaging, and independent Hermes runtime state, errors, and destruction.
See [known Windows limits](windows-issues.md). Optional OP-SQLite SQLCipher, libSQL,
Turso, and vector builds are not enabled. WebView follows upstream Windows prop
coverage and does not promise macOS-only WebKit features.

## Library fixes

Spark also carries fixes, mostly for libraries that work without a patch, in `patches/fixes/<name>@<version>.patch`. They come with the installed Spark, not from the registry, and apply only to exactly that version, also when another library brings it along; other versions build as they are. They share a library's Spark patch layer and receipt, and `spark.patches` turns them off the same way. An app patch goes on top of them. If patches conflict, preparation stops. Rebase the app patch on Spark’s changes or explicitly disable Spark’s optional fixes for that package.

| Library | What Spark fixes |
| --- | --- |
| `react-native-macos` 0.83.2 | A view with both a shadow and hidden overflow crashed when children mounted. Layout events were lost when another thread committed first, which left lists blank. Presses stopped after text selection swallowed a mouse-up. VoiceOver can press `Pressable`s and reads tabs with their selected state. Clicking a text field that is being edited no longer ends the editing, and text fields handle `keyDownEvents` for key equivalents. `setNativeProps` is safe while animations commit and mounts with the surrounding React commit. Native-driven `Animated` uses the same module as iOS. |
| `react-native-worklets` 0.12.2 | Animation frames that the main thread missed on macOS were replayed in a burst, and a stopped frame queue could run once more. |
| `react-native-screens` 4.23.0 | On iOS, a large title could lay out forever, or leave a gap after it collapsed. |
| `react-native-webgpu` 0.20.0 | Crashes when the app quits, and GPU memory counted against the JavaScript heap limit. |
| `@shopify/react-native-skia` 2.14.0 | On macOS: blank recycled views, the wrong pixel density beside a second display, view snapshots, and a crash when a video is released during a frame. |
| `lottie-react-native` 7.3.8 | Its macOS pod was turned off. |
| `react-native-enriched-markdown` 1.2.0 | On macOS, closing the menu of selected text cleared the selection, so Command-C copied nothing, and scrolling could show code blocks partly undrawn. |
| `react-devtools-core` 6.1.5 | Development builds kept every unmounted native view in memory. |

### React Native on Windows

Spark patches the original components and native module registry in `react-native-windows@0.83.2`. Keep importing them from `react-native`. To skip these fixes, set `"spark": { "patches": { "react-native-windows": false } }` in the app’s `package.json` and rerun native preparation.

| Component | What Spark fixes |
| --- | --- |
| `Text` | Text wraps again when its width changes. Padding and corners work. The default font is Segoe UI Variable, and Mac system font names use the matching Windows font. Text of size 0 no longer ends the app. |
| `Pressable` | Narrator can press it, change its state, and call it by the text inside. It takes the keyboard when the mouse goes down, not after `onPress`. |
| `ScrollView` | Hidden scroll bars stay hidden, and a bar appears when the content grows. |
| `TextInput` | Quickly typed letters aren't lost, line ends are `\n`, Enter submits the whole text, and right padding is kept. |
| `TurboModuleRegistry` | Native promise rejections carry an error message, stack and native details. |

Spark also repairs React Native Windows itself while the app runs: drags that leave the window, text fields that ended the app, and fonts for Chinese, Japanese and Korean. Those repairs are for 64-bit apps with exactly version 0.83.2. With any other, Spark leaves them out and logs a warning.

## App patches

Spark applies its version-pinned patch to a library first, then the app's own `patches/<lib>@<version>.patch` (scoped names use `+` for `/`), for any library. `spark patch <lib>` copies the library, with Spark's patch and any existing app patch, to a temporary folder for editing; `spark patch <lib> --done` saves its diff against the Spark-patched library. It works in the nearest folder up from the current one that is a Spark app, has a `patches/` folder or has a `spark` field in `package.json`, such as a monorepo root; `--root <dir>` names where the library is installed and `--out <dir>` where `patches/` is written. With `--out` elsewhere, the installed copy stays as it was until an app root reads the patch. Each patched package's `spark.dependencyPatch` receipt records `patchHash` (Spark) and `appPatchHash` (app), and native preflight checks the app hash against the current file. An app patch pinned to another version stops native preparation and names the patch to redo; all files are verified before any is written.

Run `spark doctor` after dependency upgrades to find stale app patch versions, patches for libraries that are not installed, and conflicts with Spark's patches. It checks convention files, patch-package files, and Bun/pnpm `patchedDependencies`, prints a `Fix:` line for each issue, and leaves installed files and receipts unchanged. For a stale or conflicting patch, save your changes, remove the old patch and any package-manager declaration, reinstall the library, then recreate the app patch with `spark patch <lib>`.

One install holds one app patch set. The receipt's `appRoot` names the app root whose patch the library carries. When several app roots share one `node_modules`, such as workspaces in a monorepo, native preparation in a root with a different app patch for that library (or none, for a library Spark patches) stops instead of swapping layers back and forth. Keep the patch at the shared root and give every app root the same file.

Each patched library keeps the app patch it carries in `.spark-app.patch`, so editing or deleting an app patch needs no reinstall: native preparation undoes the kept patch, then applies the current one or none. A library patched before Spark kept that file, or an app patch removed from a library that isn't a direct dependency, falls back to the old way: delete `node_modules/<lib>` and reinstall.

patch-package `patches/<lib>+<version>.patch` files and Bun/pnpm `patchedDependencies` are installed by the package manager. Spark leaves them alone unless it also patches that library; then it undoes the package-manager patch, applies its own, reapplies the app's and warns. `"spark": { "patches": { "<lib>": false } }` in the app's `package.json` skips Spark's patch for that library, with a warning that desktop support isn't guaranteed. Fixes every Spark app needs belong in Spark's own patch.

## Optional backend dependencies

Apps using `/markdown`, `/html`, `/webview`, or `/sqlite` must install the matching
optional peer: `react-native-enriched-markdown@1.2.0`,
`react-native-enriched-html@1.1.1`, `react-native-webview@16.0.0`, or
`@op-engineering/op-sqlite@18.2.1`. Starter overrides pin compatibility without
installing these libraries. `spark doctor` reports missing app declarations or
installations for these imports. Keep the SDK archive overrides for WebView and
SQLite; see the installed UPGRADING.md. Nitro Modules and Runtimes remain hard
core dependencies, as do utilities and tooling used at runtime. Type-only tooling
belongs in development dependencies.

Universal apps targeting Windows must exclude `react-native-enriched-html` and
`react-native-enriched-markdown` in `expoByPlatform.windows.autolinking.exclude`
in `desktop.config.json`, because these backends have no Windows implementation.

For installed Enriched Markdown and HTML backends, Spark applies their
checked-in compatibility patches automatically, using the install
and native-preparation boundaries. Direct app declarations activate config hooks;
desktop discovery also supports backends reached through app dependency edges.
Applications do not need a package-manager patch declaration. Reinstalls and disabled install scripts are
handled by native preparation. The backends remain ordinary npm dependencies;
their implementations are not extracted into the Spark archive. Production builds
can prune their native modules when unused. Upstream Markdown already supports
macOS; its patch adds fixes and extensions, including list Tab/Shift-Tab
indentation, rich HTML paste as Markdown, and trailing whitespace preservation
on paste.

Markdown math and syntax-highlighting assets retain the upstream per-application
configuration (`enriched-markdown` in the application's `package.json`). Those
features can download and compile additional assets; automatic compatibility
patching does not change that configuration.
