# Changelog

## Unreleased

- patches: Spark fixes the exact versions it uses of React Native macOS, Worklets, Screens, WebGPU, Skia, Lottie, Enriched Markdown and React DevTools. On macOS a view with a shadow and hidden overflow no longer crashes when children mount, and lists no longer stay blank after overlapping commits. App patches go on top, and `spark.patches` turns a library's fixes off. See [library fixes](docs/external-libraries.md#library-fixes).
- cli: Every macOS build checks Spark's edits of React Native macOS and Expo by the files' contents, so a reinstall can't drop them. A change in any patched file rebuilds the app.
- [Behavior change] cli: `spark package` stops before signing if a file in the app names your home folder, except where `CI` is set. Release and Runner builds use relative source paths, and Spark's own archives no longer contain any of the packager's folders.
- [Behavior change] app: Windows asks the quit guards before a sign-out or shutdown, and waits up to ten minutes for a close or quit guard. An app whose hidden main window has no visible window left quits with its last window.
- app: Files on Windows network paths open. An open request that can't be read is skipped and logged instead of blocking the others.
- files: `listEntries`, `stat` identities, `trash({ expectedIdentity })` and recursive watches of missing folders work on Windows. There a recursive watch no longer reports changes beside its folder, paths may be longer than 260 characters, junctions are links, locked files can be described, and a file in use rejects with `E_BUSY`.
- processes: Windows keeps the result of a program that ends before its input is closed.
- processes, ai: Windows finds commands that npm, pnpm or Yarn installed, such as Claude and Codex, and starts them without the command prompt.
- fff: `FileFinder.create` has `multiGrep` on Windows, as on iOS.
- cli: A failing native method on Windows rejects with a real `Error` that has a message, code and stack.
- patches: Native modules that use Nitro's promises, dates, errors or type names link on Windows, and Nitro compiles there with Visual Studio 2026.
- ui: Windows drop targets work in scrolled views, and a drag that leaves the window or is cancelled ends.
- [Behavior change] settings: On macOS the page title stays in view while its page scrolls.
- windows: Windows apps get fixes for React Native Windows 0.83.2 while they run: a drag that leaves the window keeps getting moves and its release, a text field that fails to draw no longer ends the app, and Chinese, Japanese and Korean text each uses its own font. With any other version Spark leaves them out and logs a warning.
- [Behavior change] windows: Spark patches `Text`, `TextInput`, `Pressable` and `ScrollView` in React Native Windows 0.83.2. Text wraps again when its width changes, and uses the Windows 11 fonts, also for Mac font names. Narrator can press a `Pressable`, which is named after its text. Text fields keep quickly typed letters. Spark also patches `TurboModuleRegistry` so native errors include a message and stack. See [React Native on Windows](docs/external-libraries.md#react-native-on-windows).
- [Behavior change] ui: On Windows, Spark draws its controls with React Native views in WinUI's look, and no longer hosts XAML controls. They follow light, dark and contrast themes and the accent color, work with the keyboard and Narrator, and fit their labels. `RadioGroup`, `SegmentedControl`, disclosure buttons, `symbol`, `size`, borderless `Select`, colored `TextInput`s, `maxLength={0}` and `blur()` now work there.
- [Behavior change] ui: `Sidebar`, `SidebarSplitView`, `SplitView`, `Table`, `Popover`, `Sheet`, `ProgressIndicator`, `SwipeActions`, `SFSymbol`, `GlassView` and `TextInputSearch` work on Windows, and their `get*Availability()` says so. `Sidebar` and `Table` need the optional peer `@legendapp/list`. See [On Windows](docs/ui.md#on-windows).
- [Behavior change] dialogs: On Windows, `showMessage` and `confirm` draw a WinUI dialog in the window, in its light or dark colors, instead of a Win32 task dialog. `showPrompt` and `showAboutPanel` work there. See [dialogs](docs/desktop-api-expansion.md#text-prompts).
- [Behavior change] context-menu: On Windows, `showContextMenu` shows a WinUI menu in the window's light or dark colors. A new menu takes the place of the open one instead of rejecting with `E_BUSY`.
- windows: On Windows, a window's title bar follows `Appearance.setColorScheme`, and `restoreBounds` also remembers that a window was maximized. Content fills a window that was resized before its first render.
- [Behavior change] menus: On Windows, `createMenu` adds the commands every Windows app has, such as Exit, the editing commands, Full screen and About. App-menu items go to File and Help, `Cmd` in a shortcut is `Ctrl`, and role items, alternates and mixed checkboxes work. See [application menus on Windows](docs/menus.md#application-menus-on-windows).
- [Behavior change] shortcuts: On Windows, `registerShortcut` comes before a menu item with the same keys, and menu shortcuts leave a text field the keys it needs.
- shortcuts: `/shortcuts/keyboard` and `/shortcuts/commands` work on Windows, with the shortcut settings in WinUI's look. See [commands on Windows](docs/commands.md#on-windows).
- ui: `/ui/settings` works on Windows, where a settings window shows one page at a time. `createSettingsWindowOptions` takes a `macos` and a `windows` group and uses the platform's own.
- windows: On Windows, changing a window's `appearance` more than once redraws its contents each time, also in an app with its own color scheme.
- windows: On Windows, every window that `openWindow` opens can draw a title bar, popovers and dialogs, also without a `WindowProvider` and when it shows the main window's component. A title with almost no room left goes away.
- menus: On macOS, changing a menu's items no longer replaces, and so closes, open menus of the menu bar.
- windows: New Windows windows are drawn in their own background color and carry the app's icon.
- cli: `spark build` makes standalone Windows releases for x64 and ARM64, and `spark package` an installer for them. Installers are not signed yet. See [Windows installers](docs/packaging.md#windows-installers).
- windows: Windows apps keep drawing after the graphics driver restarts or the GPU is removed; before, their next text or picture ended them. The first window opens in the theme the app used last.
- [Behavior change] webview: On Windows, web views keep their cookies and storage in the app's data folder instead of beside the program, where an update would delete them.
- cli: Spark finds PowerShell from the Microsoft Store. Windows apps build again without `expo.windows` in their configuration and without Spark's file modules. Windows builds generate the code of Spark's own native modules. Development builds register the app's links and file types; before, they stopped there with `spawn pwsh.exe ENOENT`.
- ios: `/app`, `/app/documents`, `/files`, `/dialogs`, `/context-menu`, `/system`, `/ui/symbol`, `/ui/glass` and `/ui/search` run on iOS, on React Native and optional Expo peers. `/fff` has `multiGrep` there. What iOS can't do still reports itself unavailable. See [Spark on iOS](docs/ios.md).
- shortcuts: `formatHotkey` uses the Mac symbols on iOS.
- ios: Apps with a `desktop.config.json` of their own launch when built with Xcode 27, which requires the scene life cycle that Expo SDK 55's template lacks. Declare `UIApplicationSceneManifest` in `expo.ios.infoPlist` to keep your own scenes.

### New public API

Everything here is for macOS unless it says otherwise.

- `@legendapp/spark/files`: `listEntries(path)` with `DirectoryEntryInfo`, which is `list` with each entry's type; `FileInfo.identity`; and `trash(path, { expectedIdentity })` with `TrashOptions`, which leaves a file alone if it was replaced since the app read it. Also on Windows and iOS.
- `Sidebar`: `onPressStart` with `SidebarPressStartEvent`; `onContextMenu`; `contextMenuTargetId`; `contextHighlightEnabled`; `onFileDrop` with `SidebarFileDropEvent`; `listStyle="inset"`; and `SidebarItem` children beside `items`.
- `Sidebar` items: `symbol`, `symbolColor`, `symbolSize`, `color`, `indent`, `disclosure` and `disclosureColor`.
- `Sidebar`: `windows` with `SidebarWindowsOptions` and `SidebarRowKeyEvent` (Windows): `dragSource`, `onRowKeyDown` and `selectionFollowsFocus`.
- `SidebarSplitView`: `contentGlassTint`, `contentGlassUnderSidebar`, `sharedGlassTint`, `dividerColor` and `startupPending`.
- `@legendapp/spark/dialogs`: `destructive` on `MessageDialogButton` and `ConfirmOptions`, and `@legendapp/spark/context-menu`: `destructive` on action items (macOS, iOS). They mark a choice that deletes or discards something in red. Windows accepts them and draws a normal button or item.
- Window options: `showBehind`, which opens a window directly behind another one without taking its focus, and `macos.startupSplitView.waitsForReady`, which holds the startup shell until `startupPending` clears.
- Native: `LegendPreparePrecreatedSplitWindow`, for custom hosts that prepare a split window before JavaScript asks for it.
- Window options: `windows` with `WindowsWindowOptions` (Windows), also in `desktop.config.json`, for a title bar in WinUI's look with the app's menus, controls and a toolbar over Mica. `@legendapp/spark/windows/windows` has `addWindowsWindowListener`, `focusToolbarSearch` and `setToolbarItemText` for it. See [title bar on Windows](docs/api-window-contract.md#title-bar-on-windows).
- `@legendapp/spark/ui/windows` (Windows): WinUI's colors, type and icons, and the pieces for controls and dialogs of your own, such as `useWindowsTheme`, `Press`, `Slider`, `Dialog` and `presentDialog`.
- `@legendapp/spark/ios` (iOS): `getDocumentsDirectory`, `getTrashDirectory`, `toSandboxPath`, `fromSandboxPath` and `isImportedCopy` for the app's own folders, and `registerFileProvider` with `FileProvider` and `FileProviderEntry`, and `registerProcessProvider` with `ProcessProvider`, which bring files and programs from another computer.
- `desktop.config.json` (Windows): `windows` with `icon`, `publisher`, `installer.languages` and `installer.commandLineTools`, typed as `WindowsConfiguration`; and `documentTypes[].extensions`.
- `package.json`: `spark.patches` accepts the names of the [libraries Spark fixes](docs/external-libraries.md#library-fixes) (all platforms).

## 0.0.11

macOS 14+ (Apple Silicon) supported; Windows preview, not yet verified

- [Breaking] Optimized macOS builds now consistently use the default MMKV store under `<bundle id>/Spark/mmkv`. If a previous build used `<bundle id>/mmkv`, back up both stores and plan a migration before deployment. See [the upgrade guide](packages/desktop/skills/spark/UPGRADING.md#0011).
- New blank TypeScript apps select React Native or Expo registration from the production imports. macOS Release builds omit unused Expo pods and Worklets when native dependencies allow it.
- Fresh macOS starters can bundle without PowerShell even when Expo Desktop installs React Native Windows indirectly.
- When the app has no local Hermes compiler in Pods or the React Native SDK, macOS customization toolkits use the compiler installed by React Native macOS.
- [Behavior change] Restored macOS windows keep their saved dimensions when given only a default size. Supply both position and size to override the saved frame. Collapsed sidebars stay closed during startup.
- Set `macos.lifecycle.mainWindow.windowless` to run a macOS controller that opens managed windows without creating a native main window.
- Use `<TextInput variant="search" />` for a single-line search field. macOS centers its editor and buttons together.
- App-supplied menu icons remain visible on macOS 27. SQLite now passes an explicit read-only flag when opening databases. The macOS FFF search library is smaller.

## 0.0.10

- [Behavior change] On macOS, `FileFinder.create()` now waits for the initial file scan. Pass `waitForScan: false` to keep the previous behavior and show progress during the scan.

## 0.0.9

- Search indexed filenames and file contents on macOS with `@legendapp/spark/fff`. Each workspace has its own index, watcher and search queue.
- Metro skips Windows CLI probes when Spark apps start on macOS.

## 0.0.8

macOS 14+ (Apple Silicon) supported; Windows preview, not yet verified

- printing: Add `@legendapp/spark/printing` with the macOS print panel, page setup and headless PDF export of text, HTML, PDF, window or view content (#285).
- displays: Add `@legendapp/spark/displays` with macOS display details (origin, safe area, refresh rate range, color space, EDR headroom) and change events with a computed difference (#324).
- files: Add security-scoped bookmarks, Full Disk Access status, coordinated IO, open with, file icons, thumbnails, Quick Look, extended attributes, quarantine and disk space, each with its own availability query (#231).
- [Behavior change] `/files` writes on a read-only or full volume reject with `E_READ_ONLY` or `E_NO_SPACE` instead of `E_NATIVE` or `E_PERMISSION_DENIED`; the new printing `exportPDF` reports the same codes. On macOS, files, app, notifications, processes, system and PDF export failures with a Cocoa error and no more specific code report the code of the POSIX error it wraps. See UPGRADING.md (#231).
- ui: Add `TextInput` `onFocus`, `onBlur`, `onSubmitEditing`, `maxLength`, `autoFocus`, `variant="borderless"`, text `color` and `fontSize` in `style`, and `focus()`/`blur()` on its ref, with React Native's behavior. `macos.showFocusRing` hides the macOS focus ring. On Windows, a style `color`, padding or `maxLength={0}` reports `E_UNSUPPORTED_PLATFORM` and `blur()` throws.
- [Behavior change] `TextInput` centers single-line text vertically at any height, including Android, which aligned it to the top. `style` padding insets the text inside the field: macOS ignored it and web padded around the input box. See UPGRADING.md.
- keyboard: Follow Command-remapped keyboard layouts for the macOS Close and Settings shortcuts.
- ui: Keep the macOS sidebar's AppKit-adjusted inset when unrelated props update or the view is re-inserted.
- cli: Rebuild native hosts when an app patch for a native package changes, including pnpm-workspace.yaml patches and patches at an owning workspace root.
- cli: Keep an app's existing patch when `spark patch <lib>` is run again, so `--done` no longer drops it, and save patches from a cloned `node_modules`.
- cli: Close the running app before `spark dev` re-applies a changed app patch, and reopen it after, so Fast Refresh does not push the patched sources into the open app.
- audio: Recover from a corrupt cached Expo Audio archive when packing.
- files: Stop Windows apps from terminating when they receive binary results: file reads and chunks, clipboard images and process output.
- files: Accept `/` in Windows paths given to Trash, file icons, thumbnails, open with and show in folder.
- cli: Build iOS Release apps with `spark build --platform ios`, with no `SPARK_PLATFORM` needed.
- cli: macOS standalone Release builds use stripped Release Hermes after CocoaPods installs and require a JavaScript source map. Packaging stores the verified matching map privately under `.spark/packaging/` for symbolication because it contains the app's full source.

## 0.0.7

macOS 14+ (Apple Silicon) supported; Windows preview, not yet verified

- [Breaking] Require `@legendapp/list` 3.7.3 or later for macOS settings windows. Page jumps use Legend List's updated handling of temporary render pins. See UPGRADING.md (#571).
- [Behavior change] `createSettingsWindowOptions()` hides native titlebar text by default. Use the in-pane `SettingsPage` heading, or pass `{ macos: { titleBar: { titleVisibility: "visible" } } }` to keep showing the native title. See UPGRADING.md (#570).
- ui: Align macOS settings pages below the titlebar on direct open and sidebar jumps, including a last page taller than the window (#570).
- ui: Restore split view panes before Fabric recycles them, so a closed window's sidebar is not reused hidden or zero-sized in another component.
- patches: For Spark 0.0.6 and later, use a new `react-native-enriched-markdown` 1.1.1 patch so the mouse cursor stays with views drawn over markdown text, such as a floating format bar. Earlier Spark versions keep the previous patch.
- ui: Show readable media-key labels in `HotkeyCapture` (⏯, ⏭, and ⏮ on macOS; Play/Pause, Next Track, and Previous Track on Windows). Stored binding names are unchanged (#572).

## 0.0.6

macOS 14+ (Apple Silicon) supported; Windows preview, not yet verified

- [Breaking] Require `@legendapp/list` 3.3.4 or later for macOS settings windows. Pages size to their content, and the native title and sidebar selection follow the visible page. Use `SettingsPage.heading` to customize or hide the new in-pane heading. See UPGRADING.md (#568).
- ui: Give macOS settings pages larger in-pane titles (SF title2, 17/22 pt regular) so they stand apart from 13/16 pt semibold card section headers (#569).
- test driver: Answer React Native’s Metro `/status` request from the Kitchen Sink one-shot bundle server (#567).
- ui: Match macOS settings row and section spacing to Journal (#565, #566).
- cli: Compile the directory swap helper with the selected full Xcode toolchain and its SDK. Use standard Xcode when Command Line Tools are selected (#564).
- macos: Use the local computer name for Expo Constants’ `hostName` to avoid blocking hostname resolution during startup. Fit settings segments to their labels and bundle the macOS prebuild template for offline project generation (#563).

## 0.0.5

macOS 14+ (Apple Silicon) supported; Windows preview, not yet verified

- [Breaking] Move macOS settings windows from `@legendapp/spark/settings/window` to `@legendapp/spark/ui/settings`. Declare pages as children to get a shared scrolling view with a sidebar that follows the visible page. See UPGRADING.md (#561).
- ui: Add controlled `Switch` and support `Select variant="borderless"` on macOS and web (#561).
- test driver: Reconnect the macOS mount gate to the reloaded React host, isolate app state per flow while testing the exact release artifact, and retain partial diagnostics in per-flow failure bundles (#560).
- macos: Verify signed release apps for invalid Mach-O load paths, unexpected entitlements and development files. Add `bun run release:check` and a Kitchen Sink startup probe. Publish completed local builds with an atomic directory swap (#562).

## 0.0.4

macOS 14+ (Apple Silicon) supported; Windows preview, not yet verified

- [Breaking] Move persistent macOS file and default MMKV data to `~/Library/Application Support/<bundle id>/Spark` with automatic ownership-checked migration. Ambiguous legacy data and IO errors stop startup; rebuild custom hosts and back up data before upgrading (#541).
- cli: Add `spark migrate` to preview and apply migrations at the app's installed Spark version without installing; `spark create`, template initialization and `spark add desktop` stamp `.spark/version`, and external generators can call `spark migrate --init` (#542).
- cli: Add `spark prebuild --platform macos` to generate the macOS project and install or repair Pods without compiling the app (#543).
- patches: Apps can layer their own `patches/<lib>@<version>.patch` on Spark's native patches; `spark patch <lib> [--done]` saves one, including from a monorepo root, and `spark.patches.<lib>: false` skips Spark's patch with a warning (#538, #539).
- windows: Add `macos.titleBar.tintColor` (one color or a light/dark pair) over the titlebar material (#540) and a `showWindow` `activate` option that activates an inactive macOS app before focusing (#536).
- docs: Add agent API reference skills (#537).
- cli: Report stale, missing and conflicting app patches with actionable fixes in `spark doctor` (#545).
- clipboard: Keep original `expo-clipboard` imports working on macOS for text, HTML and PNG images; fix the native binary-write response (#547).
- ci: Run source/package gates and the packed creator smoke on macOS only (#544).
- dialogs: Keep original `expo-document-picker` imports working on macOS with Expo-shaped assets and cache copies; unsupported MIME filters and options reject (#546).
- validation: Reject unsupported runtime options, invalid package metadata and unavailable AppKit symbols instead of silently dropping or substituting them. Keep the standalone creator self-contained (#548).
- patches: Check native dependencies against a versioned, SHA-pinned patch registry with an offline fallback and repair commands. Keep `spark doctor` read-only while rejecting invalid receipts and downgrades (`c14c68bc`, `8864a5de`).
- macos: Keep dynamic `PlatformColor` tints on `SFSymbol` without crashing (`15d1fbdb`).
- ui: Add Checkbox, disclosure buttons, intrinsic button sizing, segment sizing and plain Sidebar lists. Fix leading segmented toolbar placement (#550).
- patches: Add a `react-native-nitro-zxing@0.3.1` patch with NitroModules headers for static builds, and retain the 0.3.0 recipe (`612f0ebe`).
- windows: Preserve disabled toolbar buttons and stop unrelated updates from growing windows. Add subtitles and toolbar progress (#553).
- ui: Add Button symbols and control sizes plus a standalone `ProgressIndicator` (#553).
- ui: Add Sidebar group rows, collapsible trees, counts, double-click and multiple selection (#554).
- ui: Add Popover and RadioGroup. Add native macOS window tabbing and fix collapsing toolbar search overlap (#555).
- ui: Add toolbar popups, multiline TextInput with placeholders, Table, Sheet and a trailing `SidebarSplitView` inspector (#556).
- ui: Add WinUI Checkbox, normalize Windows multiline input to `\n` and keep Sheet content mounted through its native `onDismiss` (#557).
- drag-drop: Preserve child clicks, report native session starts with `onDragStart` and add `dragPreview="snapshot"` on macOS (#558, `37386cfc`).
- windows: Deep-merge Navigator window options so partial overrides keep registered defaults (#558).
- ui: Add nestable `SplitView` at `@legendapp/spark/ui/split-view` and Table `onColumnResize`. Fix a nested `SidebarSplitView` resize crash (#559).
- Not included: the SecureStore original-import adapter remains held for verification.

## 0.0.3

macOS 14+ (Apple Silicon) supported; Windows preview, not yet verified

- [Breaking] Move the default macOS `react-native-mmkv@4.3.2` store from `~/Documents/mmkv` to the app's namespaced Application Support folder. Existing data is not moved automatically; see UPGRADING.md before deploying.
- Add version-pinned macOS integrations for desktop libraries, including MMKV, Unistyles, Quick Crypto, Nitro Fetch, Blur, Expo modules, image and date pickers, React Navigation and Expo Router. Keep app-owned dependencies and review platform limitations in `docs/external-libraries.md`; rebuild custom runtimes.
- Fix native image sizing/backgrounds, optional dependency patch discovery, macOS codegen paths and macOS 14 pod targets; expand Kitchen Sink library and pointer checks.
- Cache native compatibility inputs between CLI dev refreshes to reduce idle CPU work (#535).

## 0.0.2

macOS 14+ (Apple Silicon) supported; Windows preview, not yet verified

- [Breaking] Upgrade to Expo SDK 55 and React Native 0.83 (React 19.2, React Native macOS 0.83, React Native Windows 0.83, Expo Desktop SDK 55 packages). See UPGRADING.md.
- [Breaking] Remove `@legendapp/spark/camera`; `/markdown`, `/html`, `/webview` and `/sqlite` backends are now optional app dependencies (#524).
- create: New apps default to `com.example.<app-name>` bundle IDs; choose one with `--bundle-id`.
- create: The creator's `--universal` hint names an exact `npx @legendapp/create-spark@<version>` command, and pnpm's release-age gate no longer selects an older creator.
- dev: Start Metro without Watchman when Watchman stops responding; keep `spark dev --localhost` reachable on 127.0.0.1.
- ui: Keep radio semantics on Android `Select`; lay out split-view panes at their AppKit origins (#512).
- files: Watch recursive directories before they exist; report missing recursive watch directories as `E_NOT_FOUND`.
- windows: Find the main window before it is registered on macOS (#516); keep unchanged macOS toolbar items on update (#517); route macOS main window options to the host setter.
- processes: Run children on a pseudo-terminal (#511).
- Preserve macOS page scrolling over markdown blocks (#520); keep the Spark version out of created apps' `allowScripts` (#519); resolve migration dependencies through the app's installed Spark (#513).

## 0.0.1

macOS 14+ (Apple Silicon) supported; Windows preview, not yet verified

- First stable release, promoting 0.0.1-next.10.

## 0.0.1-next.10 — preview

macOS 14+ (Apple Silicon) supported; Windows preview, not yet verified

- Add 0.0.1-next.10 upgrade notes
- Add 0.0.1 upgrade notes
- cli: Print the Runner download heading directly above its progress bar
- cli: Show Runner download progress instead of a keypress prompt when the session opens automatically

## 0.0.1-next.9 — preview

macOS 14+ (Apple Silicon) supported; Windows preview, not yet verified

- Finalize next.9 upgrade notes
- fix: keep pnpm overrides in YAML and resolve one Expo in starters

## 0.0.1-next.8 — preview

macOS 14+ (Apple Silicon) supported; Windows preview, not yet verified

- Add next.8 upgrade notes
- chore: bump expo-desktop SDK 54 packages to latest patch
- fix: keep unset NODE_OPTIONS empty during PnP creation
- fix: support stable npm and GitHub releases
- fix: derive the npm release channel from the version
- fix: publish npm packages straight to their release channel
- fix: support create-spark under Yarn PnP
- test(windows): define safe mode in close-guard fixture
- docs(dialogs): Describe owned About panel lifetime
- fix(dialogs): Reuse About panel and unblock pending flows
- test(app): verify relaunch preserves pending quit decisions
- fix(updates): respect defaults domains and report cancellation
- test(e2e): say only the appearance getter is unsupported on Windows
- fix(kitchen-sink): reset a window override that lands after the screen closes
- fix(system): report light appearance when AppleInterfaceStyle is absent
- Appearance and accessibility preference events, per-window override screen (#97) (#345)
- test(system): cover Dock badge count formatting and clearing
- System: Ship Dock progress and badge counts on macOS only
- fix(kitchen-sink): own a pending Dock menu so unmount and Remove clean it up
- fix(updates): align public delta configuration and defer e2e claims
- docs(dialogs): Qualify About panel reuse behavior
- fix(app): preserve safe-mode state and snapshot relaunch arguments
- fix(dialogs): Clarify accessory values and reject blank labels
- fix(menus): validate alternates after native composition
- [KS] Menus: keep localized native root titles; exact Shift shortcuts (#449, #450) (#455)
- fix(menus): take a shortcut over from a host item AppKit withholds it for (#446) (#452)
- [KS] Menu API audit: alternates, open/close events, Help search (#74) (#217)
- [KS] API: Dock and taskbar progress, badge counts, Jump List recent items (#123) (#315)
- [KS] API: single-instance lock, second-instance forwarding, relaunch, safe mode (#60) (#241)
- [KS] Dialogs API: accessory controls, suppression, text prompt, About panel (#108) (#249)
- feat(updates): delta updates, downgrade protection, skip version (#148) (#220)
- test: allow npm release fixture lifecycle script
- test(e2e): re-approve the Kitchen Sink goldens from this branch's release build
- fix(kitchen-sink): ellipsize a long breadcrumb link instead of clipping it
- Kitchen Sink: screens for existing APIs, with their visual flows and goldens
- docs: keep the published versus local Runner guidance for the Kitchen Sink
- fix(e2e): connect to the test driver by retrying, not by watching for its socket
- test(e2e): approve the catalog goldens from the release Kitchen Sink
- fix(cli): find workspace packages in the release analysis's source map
- test(native): leave the Kitchen Sink app controller out of the reduced app
- test(e2e): check that flows' ${FIXTURES} paths exist, and add the launch-state fixture
- fix(e2e): ignore golden masks that lie outside the image
- test(e2e): plan the infra flows, the only ones on this branch
- test: run native and CLI subprocesses async with exit diagnostics; CI-measured timeouts (#297) (#300)
- [KS] Release safety: keep the test driver out of consumer release builds (#274, #340) (#349)
- [KS] Driver backend: launchApp clearState, arguments, env, openFile (#246) (#263)
- [KS] Runner: in-app driver backend adapter (#226) (#244)
- [KS] Visual golden pipeline (#53) (#239)
- [KS] In-app test driver: window capture (#52) (#236)
- feat(e2e): release gate: e2e/gate.yaml, budgets, sign-offs, bun run gate (#54) (#233)
- feat(e2e): runner core: executor, selectors, waits, restoration, artifacts, reports (#225)
- feat(e2e): check coverage: registry covers, e2e:coverage (#48) (#224)
- [KS] Kitchen Sink app shell: catalog, deep links, testIDs, legend-apps screens (#56) (#221)
- feat(e2e): YAML flow format: schema, parser, validator, linter (#218)
- docs: drop Kitchen Sink flow references that this branch doesn't have
- fix(codex): keep other processes' turns on a protocol failure
- fix(macos): keep a multiline TextInput's accessibility label on its text view (#351)
- fix(cli): link release builds reproducibly (#459) (#481)
- Fix blank ScrollView content around a ThreadedReactSurface on macOS (#396) (#488)
- [KS] Move remaining tests off sync spawns to the async subprocess helper (#303) (#327)
- Load settings windows API through one shared import (#385) (#387)
- ci: cap the macOS test step and allow for loaded runners (#375) (#384)
- [KS] RN macOS: report accessibilityState disabled and selected (#350) (#372)
- [KS] RN TextInput: natural alignment follows the layout direction on macOS (#354) (#360)
- test: run native and CLI subprocesses async with exit diagnostics; CI-measured timeouts (#297) (#300)
- [KS] Spark AppKit views follow RTL layout direction (#256) (#290)
- [KS] Sidebar rows fit and mirror; capture row selection correctly (#264, #265) (#286)
- fix(ui): lay out GlassView children top-down on macOS (#254) (#276)
- [KS] Fix Sidebar crash on mount: null oldProps in RNSidebar (#252) (#266)
- fix(codex): keep turns received before app-server exit (#262)
- fix(macos): align natural RTL text to the leading edge (#245) (#251)
- fix(macos): render RTL ScrollView content unmirrored (#234) (#242)
- fix(cli): pass the native selection to the Podfile autolinker; absolute Xcode entry file (#222) (#229)
- [markdown] expose the Markdown flavor prop (#500)
- fix: commit .spark/version in generated apps
- fix: drop unused libsql and Turso binaries from the op-sqlite archive

## 0.0.1-next.7 — preview

macOS 14+ (Apple Silicon) supported; Windows preview, not yet verified

- test: align readme and creator receipt tests with publish guard
- Add next.7 upgrade notes
- fix: guard release publishing and resume
- feat: add creator version selection flags

## 0.0.1-next.6 — preview

macOS 14+ (Apple Silicon) supported; Windows preview, not yet verified

- Add next.6 upgrade notes
- Lower release disk reserve to 30 GB
- Republish create-spark from release artifacts (next.5 creator was a local dev pack)

## 0.0.1-next.5 — preview

macOS 14+ (Apple Silicon) supported; Windows preview, not yet verified

- Make the app creator publishable as `@legendapp/create-spark`, with the same version and `next` channel as the SDK.
- Accept compatible React 19 versions as peers while keeping the starter on the tested React 19.1.4 baseline.
- Add native Markdown and HTML readers alongside editable rich text, with reviewed public exports.
- Verify local SDK and creator tarballs by scaffolding, installing, and typechecking a fresh npm app in CI.
- Rewrite the quick start and clarify platform support and prerelease installation.
- Keep fresh apps compatible with Runner when native dependencies carry workspace patch receipts.
- Preserve SidebarSplitView pane state and divider behavior.
- Make nonrecursive directory removal preserve children created concurrently.
- Remove build-machine paths and command logs from distributed archives, and include creator and starter READMEs.
- Persist pnpm 11 installation settings, dependency overrides, and local archive build approvals during creation and upgrades.
- Align the Markdown backend peer with the bundled 1.1.1 version.
- Preserve Metro module data when Fast Refresh removes and reuses imports. Keep native component specs registered once across remove/re-add transitions, including recovery from failed updates.
- Keep new and refreshed pnpm 10 apps' native peers on the SDK's patched Nitro archive.
- Update installer and diff dependencies for security fixes. Pin new creator apps' web/build dependencies and match their React DOM renderer to React 19.1.4; repair application-owned enriched-html web pins during CLI preparation and existing install paths, with doctor reporting outdated resolved dependencies.
- Include authoritative Audio and Nitro licenses and provenance in patched archives; record the missing upstream Runtimes license text.

## 0.0.1-next.4 — preview

macOS 14+ (Apple Silicon) supported; Windows preview, not yet verified

- test: allow error logs when native preflight rejects a packed build
- test: allow CLI prefix before native patch preflight summary
- fix: identify native patches in preflight error summary
- fix: make release recovery safe and retryable
- feat: fail release builds that use excluded native modules
- feat: include and automatically patch enriched Markdown
- feat: include camera with automatic native dependency patches
- feat: add @legendapp/create-spark for npm create (#288)
- feat(cli): check and upgrade app dependency pins in spark doctor/upgrade (#279)
- fix(cli): only guard react-native.config.js when spark writes it (#278)
- test: compare 1 MiB streaming-writer payload with Buffer.compare
- Merge pull request #1 from LegendApp/seth/split-view-content-list
- Merge pull request #3 from LegendApp/seth/fresh-macos-product
- Merge remote-tracking branch 'origin/main' into HEAD
- fix(ui): preserve split-view content and divider ownership
- Merge remote-tracking branch 'origin/main' into HEAD
- test: make quit-coordinator test robust to slow run loops
- fix(cli): rebuild when a legacy build receipt lacks verified product metadata
- Merge pull request #4 from LegendApp/seth/swipe-actions
- fix(ui): harden native swipe actions
- docs: record Windows Nitro and notification validation gaps
- fix: nest Windows toast actions and loop call audio
- fix: install Windows Nitro through the RNW JSI initializer
- feat: validate and serialize radio menu items
- fix: preserve native toolbar controls during menu updates
- feat(ui): native trackpad swipe actions (ui/swipe)
- fix(cli): copy the scheme's app product, not the first .app
- fix(ui): steady split view panes during divider drags
- feat(ui): native content-list column for SidebarSplitView; fix drag tearing
- Merge pull request #2 from LegendApp/seth/fix-linux-portable-gates
- test: pin macOS target arch in host-independent tests

## 0.0.1-next.3 — preview

- [Breaking] Public API contracts and window configuration changed. See the
  versioned [app upgrade notes](packages/desktop/skills/spark/UPGRADING.md#001-next3).

macOS 14+ (Apple Silicon) supported; Windows preview, not yet verified

- fix release scripts
- tweak credentials script for release
- fix: upgrade Expo Desktop to stable 1.0.0
- chore: restore Bun repository tooling without limiting consumers
- fix: reapply workspace patches after manifest receipt stamping
- fix: retain CocoaPods and Hermes caches during native preparation
- feat: automate next preview releases and latest promotion
- fix: reuse cached macOS apps and stream native build progress
- fix: await lazy window components when native surfaces restart
- Serialize notification category registration on macOS
- Read cursor position without allocating native events
- Name toolbar menu actions from the windows surfaces
- Fix collapsed parseAIJson return type and readonly invocation args
- Discriminate UpdateEvent by state
- Expose maximized window state
- Present message dialog checked only when a checkbox was shown
- Add getCursorPoint to /windows
- Route animated bounds through the portable setWindowBounds
- Add notification tones and action buttons
- Give global shortcuts the contract's options parameter
- Normalize file dialogs on defaultPath and labeled filters
- Reconcile origin release history with local main
- Checkpoint Windows file, clipboard and toast fixes
- Record patched tooling verification and remaining dependency gates
- Update CLI archive and WebSocket tooling to patched releases
- Record per-export release gates and scoped acceptance evidence
- Run full source gates on Linux and macOS in CI
- Run runtime acceptance against verified existing package archives
- Verify packed SDK consumers with installed framework peers
- Account for verified workspace patch receipts in producer fixtures
- Expose feature registration types and narrow launcher menu contracts
- Verify required native patches before preparing or launching Spark apps
- Wait for browser audio seeks to complete
- Enforce increasing Spark update build numbers
- Verify release dependency archives before portable consumer installation
- Align option validation and preserve SQLite backend error codes
- Clarify main-runtime events and settings fallback limits
- Match public menu types to supported native surfaces
- Bound Codex writes and retain cancellation ownership through startup
- Verify the complete patched package inventory before release assembly
- Retain menu ownership through update and cleanup failures
- Ship Spark license text and use the SDK version in native identity
- Preserve stream errors and expose failed handle cleanup for retry
- Keep consumer runtime singletons exclusively in Spark peers
- Wait for document reload watches to release ownership
- Stage macOS file replacements before publishing them
- Release Runner installation locks when the installer crashes
- Wait for audio player ownership before replacing hook resources
- Publish window focus callbacks only after React commits
- fix: retain an overlaid menu item's semantic role for later placements
- Show toolbar text only for a declared label
- Require the Sidebar selection callback its controlled prop implies
- Drop Apple-only icons from the hotkey settings page
- Keep a successfully opened macOS window when its read-back fails
- Keep symbol-only toolbar items icon-only
- Emit navigation keys as the codes accelerators parse
- Accept React Native view props on the WebView component
- Answer window availability synchronously
- Add copy/move options with an explicit overwrite decision
- Validate openFile, readChunks and writeChunks option keys
- Return the real clipboard write result from setStringAsync
- Read out-of-range SQLite integers as text instead of rejecting them
- Isolate desktop event subscribers from each other's exceptions
- Stop identity-only changes from re-running native menu and keyboard work
- Freeze the public export surface so internals cannot leak by `export *`
- Keep the raw window bridge transport out of the public API module
- fix: honor app overrides in native dependency discovery
- fix: point native probe source to legend-spark
- fix: include Codex in desktop Apple autolinking
- fix: refresh native builds when package paths change
- fix: bind unwired macOS settings menu slot
- Remove SQLite benchmark artifacts
- perf: decide keyboard consumption natively without blocking
- docs: codify direct API execution and performance validation
- perf: pass file clipboard and process bytes through native buffers
- perf: reuse native presentation resources on small updates
- perf: route desktop events directly and remove auth polling
- perf: drive audio readiness and observation from backend events
- perf: compile shortcut bindings when registrations change
- perf: remove redundant settings snapshots and serialization
- perf: submit SQLite queries directly to native backend
- test: benchmark NitroSQLite 10 against Spark SQLite backend
- Move AI execution packages into Spark
- Finish API consistency review and preserve cleanup failures
- Consolidate tooling imports and validate CLI commands
- Type app configuration and align initial window geometry
- Expose imperative lifecycle cores and enforce hook design rules
- Add portable tray images and bind actions to native instances
- Clear stale Android audio artwork and verify hook ownership
- Align file and message dialog window ownership
- Consolidate window ownership, geometry and native chrome APIs
- Unify settings-window pages and selection ownership
- Own specialized UI events and explicit pane composition
- Align common UI control contracts and controlled values
- Consolidate generic drag and drop contracts
- Unify application events and awaited quit decisions
- Unify command bindings and own keyboard listener lifetimes
- Unify process targets, byte IO and termination contracts
- Normalize authentication results and retryable session cleanup
- Separate URL linking from typed document requests and history
- Own application menu lifetimes and target semantic commands
- Give system registrations and launcher menus explicit ownership
- Align tray menus and resource ownership contracts
- Define shared menu items and require context menu ownership
- Share shortcut parsing and make registration cleanup retryable
- Unify media session commands ownership and cleanup
- Make audio readiness commands and disposal consistent
- Separate notification content scheduling and removal contracts
- Consolidate native update configuration and check contracts
- Give observable settings explicit readiness and persistence lifecycle
- Make settings storage explicit and validate typed reads
- Keep one Expo-shaped clipboard and secure storage API
- Scope file scans to each call and consolidate file watching
- Normalize file IO and make resource cleanup retryable
- Consolidate dialog contracts and move file helpers under files
- Own WebView props events and refs behind a Spark adapter
- Own SQLite query and transaction contracts in Spark
- Define shared API contracts and record approved cleanup scope
- Preserve corrupt settings and keep navigator window identities stable
- fix: report Metro readiness before Expo dependency checks
- feat: provide shared desktop app capabilities through Spark
- feat: forward app launch arguments through Spark dev
- fix: discover symlinked native podspecs during autolinking
- fix: resolve analysis entry from the app project root
- fix: support shared Metro roots and native URL scheme arrays
- feat: add configurable native lifecycle and opt-in quit handlers
- feat: support existing macOS AppDelegate hosts in Spark
- fix: preserve active development sessions during CLI rebuilds
- fix: restore upstream package URLs in npm lockfile
- docs: update Spark installation and automatic Runner instructions
- feat: support Intel macOS builds and Runner distribution

## 0.0.1-next.2 — preview

This is an experimental preview of Legend Spark, a React Native and Expo SDK
for desktop applications. The package exposes 51 documented entry paths across
application APIs, UI, configuration, diagnostics, and tooling. The presence of
an export does not certify implementation or runtime support on every platform.

The release workflow now verifies release input provenance and required native
patches, stages dependency archives with the project so clones can reinstall
without the producer machine, and checks consumer dependency integrity before
package-manager lifecycle work. Runner lock recovery, package graph constraints,
update version monotonicity, and packed-consumer resolution also have regression
coverage.

This preview is not a production-readiness claim. Windows native compilation and
runtime acceptance, Intel macOS native acceptance, clean-recipient Runner install
and launch, and Developer ID signing/notarization remain separate release gates.
See [release readiness](docs/release-readiness.md) and the
[release evidence dossier](docs/release-test-dossier.md) for status and required
evidence. The preview channel remains `next`; this entry does not promote the
package to `latest`.
