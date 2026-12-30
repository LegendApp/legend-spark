# Upgrading Spark apps

These notes ship with `@legendapp/spark`. The new package carries the cumulative
history; do not use a moving main-branch document to decide an installed API.

1. Save the old `.spark/version`. If absent, record the installed
   `node_modules/@legendapp/spark/package.json` version. Keep a source-control
   checkpoint of app source/config and the manager lockfile.
2. Run the app's installed `spark upgrade --dry-run` (see SKILL.md for manager
   commands). It selects the current channel, reports pins and install command,
   then evaluates **every** pending migration in semantic-version order without
   writing app files. Read the planned paths and manual steps. Source/config
   conflicts are manual steps, never permission to overwrite customized files.
3. Run `spark upgrade`. Migrations update install inputs before the manager runs;
   the receipt advances only after successful installation and finalization.
   An error can leave partial edits: fix the cause and retry. Do not manually
   advance the receipt to suppress a failure.
4. From the newly installed package read SKILL.md and **all** sections below with
   `old < version <= new`. For an unrecorded/unknown old version, inspect all
   applicable history and the app's actual code. Version ordering includes
   intermediate `-next.N` previews. Do not stop at the destination release.
5. Complete `.spark/upgrade-notes.md`, which links each outstanding step here.
   The receipt tracks applied migrations, not completion of these app decisions.
   Check off completed entries; retain unresolved notes across retries/upgrades.
   Search app source for removed APIs, including namespace/dynamic imports, app
   config functions and custom native modules. Codemods preserve local binding
   names; review call semantics even if a path or imported symbol was changed.
6. Run `spark upgrade --dry-run` again and `spark doctor`, then the app's typecheck
   and tests. Rebuild custom runtimes (`spark build --dev`) for native changes and
   exercise affected desktop flows. Commit source/config and the lockfile.

## Migrate at the installed version

Use the app's installed CLI when Spark is already installed and dependency
versions must stay fixed:

```sh
spark migrate --project <app-directory> --dry-run
spark migrate --project <app-directory>
```

This command resolves Spark from the target project's `package.json`, including
ancestor `node_modules` for generated consumers sharing a root install. It never
queries the registry, changes dependency pins, or runs an installer. The preview
prints every pending migration in semantic-version order, planned paths, and
manual steps without writing anything. With no receipt, it considers all migration
history through the installed version. Apply preserves user instructions and
outstanding `.spark/upgrade-notes.md` entries. The receipt advances only after a
successful apply; partial file-write failures keep the old receipt for retry.
Running it again is safe. Malformed receipts and downgrades are rejected.

If a migration needs dependency installation, install-input edits, template
initialization, or configuration changes, apply refuses before writing any files.
Resolve the reported requirements in their owning project, then retry; use
`spark upgrade` when you intend to update release inputs and install. Manual
API/native/data review remains recorded in `.spark/upgrade-notes.md`; a successful
receipt does not certify those application decisions.

### Generated projects

`spark create` and direct Spark template initialization stamp the installed
version after initialization succeeds. A new `spark add desktop` integration
also establishes that baseline after installation succeeds.

External generators must finish writing a project using the installed version's
configuration/source, then call:

```sh
spark migrate --init --project <generated-directory>
```

`--init` explicitly attests that this is a newly generated baseline. It creates
AI pointers and `.spark/version` without replaying historical migrations; do not
use it to skip upgrades in an existing app. It accepts an absent receipt or the
same installed version, rejects older/newer/malformed receipts, and supports
`--dry-run`. Resolve `@legendapp/spark/cli` relative to the generated project's
`package.json` and invoke that file with Node when the generator shares a root
install rather than a local CLI binary. No consumer install is needed.

## 0.0.1-next.2

This preview stored dependency archives under `spark-packages/`. Current upgrades
replace those file references with pinned registry versions. Spark applies the
matching patches from the installed SDK.

## 0.0.1-next.3

Breaking: yes. This release consolidated public contracts and upgraded Expo
Desktop from beta releases to 1.0.0. Upgrade handles target dependency pins,
unambiguous JSON window changes, `/message-dialog` → `/dialogs`, and
`/expo-metro` → `/metro`. The remaining contract decisions are manual.

### Configuration and windows

In `desktop.config.json`, or `app.json` under `expo.extra.spark.window`, replace
flat dimensions and restoration flags. Min/max dimensions become `minSize` and
`maxSize`; both width and height are required. Incomplete pairs or simultaneous
old/new values require review. Values describe outer-frame logical units.

Before:
```json
{ "window": { "width": 1000, "height": 700, "restoreFrame": true, "material": "sidebar", "trafficLights": false } }
```
After:
```json
{ "window": { "size": { "width": 1000, "height": 700 }, "restoreBounds": true, "macos": { "backgroundMaterial": "sidebar", "titleBar": { "trafficLights": false } } } }
```

`openWindow` now requires a registered component and nested size/position.
`setWindowFrame` became `setWindowBounds`; positions identify their display.
`WindowInfo.frame` became `bounds`. Do not rename a function without adapting
arguments. Replace global `onWindowEvent` with per-window typed subscriptions.

Before:
```ts
import { openWindow, setWindowFrame } from "@legendapp/spark/windows";
await openWindow({ id: "editor", width: 900, height: 600 });
await setWindowFrame("editor", { x: 10, y: 20, width: 900, height: 600 });
```
After (register the `Editor` component with React Native AppRegistry first):
```ts
import { openWindow, getDisplays, setWindowBounds, addWindowListener } from "@legendapp/spark/windows";
const display = (await getDisplays()).find(d => d.primary)!;
await openWindow({ id: "editor", component: "Editor", size: { width: 900, height: 600 } });
await setWindowBounds("editor", { displayId: display.id, x: 10, y: 20, width: 900, height: 600 });
const subscription = await addWindowListener("editor", "boundsChanged", event => saveBounds(event.bounds));
// When the owner stops observing:
await subscription.remove();
```

Removed `/windows-controls`, `/windows-managed` and `/windows-react` prototype
surfaces were consolidated into `/windows` and `/windows/macos`. Rework native
chrome and React registrations using their current types; preserve component
and window identity, and retry failed asynchronous cleanup.

### Dialogs and file IO

Open/save dialogs now return discriminated cancellation results. Options use
`selection`, `multiple`, `defaultPath`, `filters` with extension lists, and an
optional `windowId`. Convert directory URLs to absolute paths deliberately.

Before:
```ts
const paths = await openFileDialog({ canChooseFiles: true, allowsMultipleSelection: true, allowedFileTypes: ["txt"] });
if (paths) await load(paths[0]);
```
After:
```ts
const result = await openFileDialog({ selection: "files", multiple: true, filters: [{ extensions: ["txt"] }] });
if (!result.canceled) await load(result.paths[0]);
// saveFileDialog likewise returns { canceled: true } or { canceled: false, path }.
```

Message dialogs live in `/dialogs` and use stable button IDs; update result
handling from numeric positions to the current result's button ID. File helpers
left `/dialogs`: use `/files` `readText`, `writeText`, `writeTextIfUnchanged`, and
`revealInFileManager`. Conditional writes return `{ written }`; reveal now
returns void and rejects failures. File copy/move use an `overwrite` option
(default false); make the app's overwrite decision explicit. Validate path and
IO option keys against the installed types.

Before:
```ts
import { readTextFile, writeTextFileIfUnchanged } from "@legendapp/spark/dialogs";
const previous = await readTextFile(path);
if (await writeTextFileIfUnchanged(path, previous, next)) markSaved();
```
After:
```ts
import { readText, writeTextIfUnchanged } from "@legendapp/spark/files";
const previous = await readText(path);
if ((await writeTextIfUnchanged(path, previous, next)).written) markSaved();
```

### Other contract changes to review

The API consistency work also affects these app-owned decisions. Compare every
used export with the installed declarations; these are not safe text renames.

- App/window quit and close guards are awaited registrations with owned cleanup;
  return a boolean decision. A rejected quit decision cancels. Events are typed;
  application identity comes from `getAppContext`, not an event snapshot.
- Menus and context menus share typed items, stable IDs and explicit owners;
  hooks have imperative lifecycle counterparts. Commands/keyboard bindings have
  separate `/shortcuts/commands` and `/shortcuts/keyboard` entry points.
- Global shortcuts have an options parameter and owned registration/removal.
  Tray, launcher, system and media registrations bind to the owning instance.
- Settings storage is explicit; observable settings have readiness/persistence
  lifecycles. Settings windows own their page selection. Do not assume an
  immediate read means persisted data has loaded.
- Links distinguish URL events from `/app/documents` document requests/history.
  Process APIs have explicit process targets, byte IO and termination semantics.
- Audio readiness/commands/disposal, media session ownership, authentication
  results and retryable session cleanup changed. Notifications separate content,
  scheduling and removal; update events discriminate by state. SQLite query and
  transaction contracts belong to Spark; large out-of-range integers can be text.
- Clipboard and secure storage use one Expo-shaped surface. WebView owns its
  props/events/refs through Spark. Controlled UI values, explicit pane composition
  and generic drag/drop contracts changed; remove assumptions about old callbacks.
- Internal transport exports are private. Use the installed public entry paths
  and types instead of importing implementation packages or relying on `export *`.

### Metro and custom native modules

`/universal` was removed. Split `nativeConfig` and `metroConfig` imports:

Before:
```js
// react-native.config.js
module.exports = require("@legendapp/spark/universal").nativeConfig(__dirname);
// metro.config.js
module.exports = require("@legendapp/spark/universal").metroConfig(__dirname);
```
After:
```js
// react-native.config.js
module.exports = require("@legendapp/spark/native").nativeConfig(__dirname);
// metro.config.js
module.exports = require("@legendapp/spark/metro").metroConfig(__dirname);
```

Existing Expo integrations keep `getDefaultConfig` + `withSparkMetro` composition,
now from `/metro`. Preserve custom transforms/resolvers. Package-manager scripts
continue to invoke `spark`; keep the installed SDK's template pins rather than
independently upgrading React/Expo.

Spark's standard AppDelegate owns React bootstrap and event dispatch. Move custom
pre-JavaScript native startup work to a linked package implementing
`SparkStartupPlugin` in `RNDesktopApp/SparkLifecycle.h`, configured under
`macos.lifecycle.plugins` and retained by native `include`. Do not subclass or
replace the delegate to override quit/reopen or file dispatch. Configure initial
window policy under `macos.lifecycle.mainWindow`:

```json
{ "macos": { "lifecycle": { "mainWindow": { "hidden": true, "closeBehavior": "hide", "reopenBehavior": "visibleWindows" }, "plugins": ["EditorStartupPlugin"] } }, "include": ["editor-native"] }
```

Register native quit decisions with `SparkRegisterQuitHandler`, reply exactly once
on the main thread, and remove with `SparkRemoveQuitHandler`. Rebuild and validate
custom runtimes after moving native startup work; preserve application data and
existing frame autosave identity. See the installed native headers and the
[native host guide](https://github.com/LegendApp/legend-spark/blob/main/docs/host-migration.md)
for fuller lifecycle semantics.

## 0.0.1-next.4

Breaking: no. Target pins and verified native archives update together. Doctor
now treats ranges as drift for the tested framework baseline. Required overrides
use `overrides` (npm/Bun), `resolutions` (Yarn), or `pnpm.overrides`. Keep the
app's manager and lockfile; workspace/catalog pins must be changed at their owner.

Before:
```json
{ "dependencies": { "react": "^19.1.0", "expo": "^54.0.0" } }
```
After (for this release):
```json
{ "dependencies": { "react": "19.1.4", "react-native": "0.81.6", "expo": "54.0.37" } }
```

Camera and enriched Markdown native dependency patches are applied by the SDK.
Use public `/camera` (removed in 0.0.2 — import `react-native-vision-camera`
directly) and `/markdown` imports; stop manually patching their bundled dependencies.
Existing custom runtimes must rebuild to include changed native code. Native
production builds fail when app source imports an excluded module:
check `spark analyze` and native-only `include` requirements rather than weakening
the selection. SidebarSplitView gained a native content-list column and swipe
actions; review customized pane composition if affected. Windows notification
actions and Nitro initialization changed; validate custom Windows native modules.

AI pointer files now refer to this installed skill. Upgrade preserves user text
and reports malformed markers. Pointer refresh alone does not migrate application
call semantics; complete every earlier section in the upgrade interval.

## 0.0.1-next.5

Breaking: no. No app source or configuration migration is required from next.4.

Create new apps with `npm create @legendapp/spark@next MyApp`. The creator and SDK
share a version and channel. React peers now accept `^19.1.0`; generated apps keep
the tested React 19.1.4, React Native 0.81.6, and Expo 54.0.37 pins.

Read-only rich text is available alongside the existing editable components:

```tsx
import { Markdown } from '@legendapp/spark/markdown';
import { Html } from '@legendapp/spark/html';

<Markdown value="# Preview" />;
<Html value="<p>Preview</p>" />;
```

Existing `MarkdownInput` and `HtmlInput` imports continue to work. Typecheck your
app and exercise any rich text views you add; rebuild a custom runtime if its
native rich text dependencies changed since your previous SDK version.

## 0.0.1-next.6

Breaking: no. No app source or configuration migration is required from next.5.

This release republishes the creator from the release artifacts. The next.5 creator was a local
development pack and could not create new apps; create them with
`npm create @legendapp/spark@next MyApp`.

## 0.0.1-next.7

Breaking: no. No app source or configuration migration is required from next.6.

Creating apps: the creator now picks which Spark release to scaffold. Pass
`--next` for the newest preview, `--latest` for the current stable release, or
`--spark-version <version>` for an exact one. Use these with pnpm and yarn,
which ignore or reject a tag in `pnpm create` / `yarn create`, for example
`pnpm create @legendapp/spark MyApp --next`. If the creator you ran does not
match the requested Spark version, it stops and prints the exact
`npx @legendapp/create-spark@<version>` command to run instead.

Publishing: releases now refuse to publish a creator that was not built from
that release's artifacts or whose version differs from `@legendapp/spark`, so a
broken creator like next.5's cannot ship again. Existing apps are unaffected.

## 0.0.1-next.8

Breaking: no. No app source migration is required from next.7.

Creating apps: `create-spark` now works under Yarn 4 Plug'n'Play
(`yarn dlx @legendapp/create-spark MyApp --next`).

expo-desktop: Spark now pins the SDK 54 expo-desktop packages to their latest
patches (expo-desktop 1.0.6, config-plugins 1.3.2, prebuild-config 1.1.3,
metro-config 54.81.3). Fixes include relaunching while an old instance runs,
reusing a running Metro, and blank windows in iOS+macOS Debug apps. expo-desktop
now reads the macOS version and build number from `expo.macos`; Spark sets these
automatically from the app's version (and `macos.buildNumber`, else
`ios.buildNumber`, else "1"), so no app change is needed. Rebuild custom
runtimes (`spark build --dev`). Do not upgrade expo-desktop packages to SDK 55
tags.

Publishing: each release now publishes straight to its channel (stable ->
latest, preview -> next). Existing apps are unaffected.

## 0.0.1-next.9

New starters write pnpm overrides only to `pnpm-workspace.yaml`, supported by
pnpm 10, 11 and 12. pnpm 12 rejects the duplicate `pnpm.overrides` previously
left in `package.json`. For existing apps, move those overrides into the YAML
file's top-level `overrides` map, remove `pnpm.overrides` from `package.json`,
and run `pnpm install` before `pnpm run dev`. Keep local `file:` archive pins.

Starters also pin Expo to `54.0.37` throughout the dependency graph.
`expo-desktop-template-bare-minimum@54.81.6` requests `expo@~54.0.35`, which
Yarn 4 can resolve to a second Expo version alongside the starter's exact pin.
For existing Yarn apps on this SDK, add `"expo": "54.0.37"` to `resolutions`
and run `yarn install`; Spark's native preflight requires one Expo version.

## 0.0.1-next.10

Clearer wording when a new app downloads the prebuilt Spark Runner: `spark dev` (and `npm run macos`) shows `Downloading Spark Runner (20.6 MB)…` with a progress bar after Metro starts, then `Spark Runner installed, opening your app…`. The "Press d to install and open it" prompt now appears only when the session doesn't open the desktop app by itself, such as with `--no-open`. No changes are needed in existing apps.

## 0.0.1

The first stable release. It contains everything from `0.0.1-next.9`, plus
clearer wording when a new app downloads the prebuilt Spark Runner.

`spark dev` (and `npm run macos`) now downloads the Runner automatically and
shows `Downloading Spark Runner (20.6 MB)…` with a progress bar after Metro
starts, then `Spark Runner installed, opening your app…`. The old "Press d to
install and open it" prompt now appears only when the session doesn't open the
desktop app by itself, such as with `--no-open`.

No changes are needed in existing apps. Update `@legendapp/spark` to `0.0.1`
and reinstall.

## 0.0.2

Breaking: yes. Spark moves from Expo SDK 54 / React Native 0.81 to **Expo SDK 55
and React Native 0.83**, and `@legendapp/spark/camera` was removed.

### Expo SDK 55 and React Native 0.83

The SDK now pins Expo 55.0.32, React Native 0.83.10, React 19.2.0, React Native
macOS 0.83.0 and React Native Windows 0.83.2, with the Expo Desktop SDK 55
packages (`expo-desktop-metro-config` 55.83.3, `expo-desktop-template-bare-minimum`
55.83.10, `expo-desktop-modules-core` and `expo-desktop-stubs` 55.0.2). Expo
Desktop CLI, prebuild-config and config-plugins stay on their 1.x releases.
React peer ranges are now `^19.2.0`.

`spark upgrade` updates the SDK-pinned dependencies and overrides in
`package.json`. For example:

Before:
```json
{ "dependencies": { "expo": "54.0.37", "react": "19.1.4", "react-native": "0.81.6", "react-native-macos": "0.81.7" } }
```
After:
```json
{ "dependencies": { "expo": "55.0.32", "react": "19.2.0", "react-native": "0.83.10", "react-native-macos": "0.83.0" } }
```

It does not move Expo modules that only your app depends on (for example
`expo-image` or `expo-camera`). Move those to their Expo SDK 55 versions, then
review the Expo SDK 55 and React Native
0.83 changelogs for APIs your app code and custom native modules use. Run
`spark doctor`, your typecheck and tests, rebuild custom runtimes
(`spark build --dev`), and exercise your app's desktop flows.

On Android, `@legendapp/spark/ui` `Select` segments now expose radio-button
accessibility semantics, so screen readers announce the selected option.

The `--universal` hint printed by the creator now names an exact
`npx @legendapp/create-spark@<version>` command.

### Camera and optional backends

`@legendapp/spark/camera` was removed. Install
`react-native-vision-camera@5.2.3` and `react-native-nitro-image@0.15.2` in your
app, with `react-native-nitro-modules@0.37.0`. Import camera APIs directly from
`react-native-vision-camera`, and `NitroImage` / `Image` from
`react-native-nitro-image`. Spark still applies its version-pinned native patches
automatically when your app depends on these libraries. Rebuild custom runtimes.

The `/markdown`, `/html`, `/webview`, and `/sqlite` APIs remain available, but
Spark no longer installs their backends. Add only the libraries your app uses
to its own `dependencies`, retaining the SDK's tested overrides:

| Spark import | App dependency |
| --- | --- |
| `@legendapp/spark/markdown` | `react-native-enriched-markdown@1.1.1` |
| `@legendapp/spark/html` | `react-native-enriched-html@1.1.1` |
| `@legendapp/spark/webview` | `react-native-webview@16.0.0` |
| `@legendapp/spark/sqlite` | `@op-engineering/op-sqlite@18.2.1` |

For WebView and SQLite, keep the exact registry version supplied
by `spark upgrade` or `spark add desktop`. Run your package manager's install,
then `spark doctor` and rebuild custom runtimes. Native discovery and patching
activate only for installed app dependencies; optional peers alone do not select
native code. Nitro Modules and Runtimes remain hard dependencies.

Universal apps targeting Windows must exclude `react-native-enriched-html` and
`react-native-enriched-markdown` in `expoByPlatform.windows.autolinking.exclude`
in `desktop.config.json`, because these backends have no Windows implementation.

The `/native` `NativeConfiguration` type now describes only Spark's emitted
`platforms` and `dependencies` overrides; use your own CLI configuration type for
extra project or dependency fields, preserved by `withSparkNative`.

New apps now get a placeholder bundle ID, `com.example.<app-name>`, instead of
`so.legend.spark.prototype.<app-name>`. Pass `--bundle-id com.yourcompany.myapp`
to `create` to choose one up front, or change `bundleIdentifier` in
`desktop.config.json` before you ship. Release builds warn while the ID still
starts with `com.example.`. Existing apps keep their ID.

`spark dev` no longer hangs on "Waiting for Watchman `watch-project`" when
Watchman stops responding. After 10 seconds it starts Metro without Watchman
for that session and suggests `watchman watch-del-all && watchman shutdown-server`
to fix it.

## 0.0.3

Breaking: yes. Spark's macOS patch for app-installed `react-native-mmkv@4.3.2`
changes its default storage location. Other MMKV versions are not patched.

Before: `~/Documents/mmkv` (shared by apps using the upstream default).
After: `~/Library/Application Support/<Spark namespace>/mmkv` (scoped to the app).
An explicit custom MMKV path is unaffected. Existing default-store files are not
moved automatically, so an upgraded app can appear to have empty storage.

Before deploying to existing users, back up their store and design an app-owned
data migration or retain an explicit legacy path until migration is ready. The
old folder may contain other apps' data: do not blindly move or delete it. Preserve
store IDs, encryption keys and MMKV companion files, and migrate while the store
is closed. Validate existing values, writes, relaunch persistence and recovery
from an interrupted migration on a copy of real data.

New version-pinned macOS integrations include MMKV, Unistyles, Quick Crypto,
Nitro Fetch, Blur, Worklets Core, image libraries, Expo modules, date pickers,
React Navigation and Expo Router. Declare libraries imported by the app directly
in its dependencies; Spark applies compatibility patches only at the tested
versions. Read `docs/external-libraries.md` in the matching release for exact pins,
setup and limitations. Some integrations use JavaScript stand-ins and do not
implement every upstream native feature. Location requires
`NSLocationWhenInUseUsageDescription` in the macOS Info.plist before requesting
permission. Windows support remains preview and is not yet verified; exclude
macOS-only dependencies from Windows autolinking as needed.

Run `spark upgrade`, `spark doctor`, and the app's typecheck and tests. Rebuild
custom runtimes with `spark build --dev`, then exercise installed desktop-library
flows, permissions and storage persistence on each app target. The CLI now caches
native compatibility inputs between dev refreshes to reduce idle CPU work
(#535); no app source change is required for that cache.

## 0.0.4

Breaking: yes.

Quit older builds, back up app data, keep bundle identifiers stable, and rebuild
custom hosts before upgrading. Persistent macOS file and MMKV stores move to
`~/Library/Application Support/<bundle id>/Spark` (#541). First launch
atomically migrates an owned legacy project-hash or display-name folder when the
new destination is absent. Unmarked data migrates only for the configured default
bundle ID; foreign folders remain untouched and existing destinations are never
overwritten. Ambiguous legacy sources and IO errors stop startup; resolve the
reported ownership/data conflict before retrying. App clones use independent
launch locks and stores; custom hosts embed the default ID in
`SparkDefaultBundleIdentifier`.

The default MMKV store therefore moves from `<Spark namespace>/mmkv` (0.0.3) to
`~/Library/Application Support/<bundle id>/Spark/mmkv`, using the same
ownership-checked migration. An explicit custom MMKV path is unaffected.

New CLI commands need no app change: `spark migrate` applies pending migrations at
the installed version (see "Migrate at the installed version" above), `spark
prebuild --platform macos` installs or repairs Pods without building, and `spark
patch <lib>` saves an app patch layered on Spark's patch. Existing
patch-package or Bun/pnpm `patchedDependencies` patches for Spark-patched
libraries now apply after Spark's patch; regenerate any that fail with `spark
patch`.

Run `spark upgrade`, `spark doctor`, and the app's typecheck and tests. Rebuild
custom hosts with `spark build --dev`, then verify settings/file/MMKV data and
relaunch persistence on each app target.

`expo-clipboard` original imports work on macOS for text, HTML and PNG images
(#547). Unsupported JPEG/quality options, URL methods, listeners and synchronous
writes reject explicitly. `spark doctor` reports stale/missing/conflicting app
patches with fixes (#545); source/package CI runs only on macOS (#544).

`expo-document-picker` original imports also work on macOS (#546). Picks return
Expo-shaped assets and copy to app Caches by default; use
`copyToCacheDirectory: false` to keep the original file URI. Common MIME filters
and multiple selection are supported; unsupported MIME filters and options reject.

Unsupported runtime options and invalid package metadata now reject explicitly
(#548). From `package.json.spark`, remove unused `pod`, `platforms` and
`windowsAdapter` fields; `nativeModules` accepts only `true`, with binding names owned by codegen.
Review toolbar/dialog combinations, nested keys and hook options against the
packaged references. Unavailable AppKit symbols reject instead of falling back to
labels. Platform-specific values still override shared settings, and valid
inactive-target configuration remains accepted.

### Native dependencies and controls

- Install and native preparation check exact library versions against the SHA-pinned patch registry and reuse bundled baseline patches and previously cached optional patches offline. Run `spark doctor` and follow its `Fix:` commands for unsupported versions. If an app owns desktop compatibility for a library, `package.json` can set `spark.patches.<library>` to `false`. Doctor stays read-only and rejects invalid receipts and downgrades (`c14c68bc`, `8864a5de`).
- Both `react-native-nitro-zxing` 0.3.0 and 0.3.1 have recipes. If moving to 0.3.1, review any app patch pinned to 0.3.0 and rebuild the native runtime (`612f0ebe`).
- `SFSymbol` accepts dynamic `PlatformColor` tints without crashing. Check system colors in both appearances (`15d1fbdb`).
- Use `Checkbox` for controlled toggles, `Button variant="disclosure"` with `expanded` for disclosure and `SegmentedControl` `size` or `distribution` to adjust segments. Recheck macOS button and checkbox layouts that relied on the old default frame. Set `style.width` or `style.height` where the frame must stay fixed. Use `Sidebar listStyle="plain"` for content lists (#550).
- `macos.subtitle` adds a subtitle and a `progress` toolbar item displays a bar or spinner. `Button` accepts `symbol` and `size`; `@legendapp/spark/ui/progress` provides `ProgressIndicator`. Check disabled toolbar actions and window size after repeated toolbar updates. Use `regular` or `small` for a progress bar (#553).
- Use Sidebar row `children` or `SidebarItem parentId` for a tree, `group` for nonselectable headings, `collapsedIds` and `onExpandedChange` for collapsible sections, and `count` for trailing totals. Existing single selection can keep `selectedId` and read `id`; use `selectedIds` and the callback's `ids` for multiple selection. `onDoubleClick` reports the row ID (#554).
- Import `Popover` from `@legendapp/spark/ui/popover` and `RadioGroup` from `@legendapp/spark/ui`. Update controlled popover visibility in `onClose` after native dismissal. Set `macos.tabbing` with a shared `identifier` to group windows, and recheck collapsing toolbar search beside other items (#555).
- Use a `popup` toolbar item for a choice with a displayed value, and `TextInput` `placeholder` and `multiline` for empty hints and wrapped inputs. Import `Table` and `Sheet` from `@legendapp/spark/ui/table` and `@legendapp/spark/ui/sheet`. Set Sheet `visible` to `false` in `onCancel` to close it. Use `SidebarSplitView inspector` for a trailing pane (#556).
- Test Checkbox and multiline input on Windows. Controlled multiline values use `\n`; normalize any app code that expected WinUI's `\r`. Verify Sheet content stays visible through dismissal and is released after the native `onDismiss` or parent window close (#557).
- Test clicks on controls inside `DragDropView` and use `onDragStart` for native session initiation. `dragPreview="snapshot"` captures the source on macOS; `"default"` uses the system image, as Windows does for either setting (#558, `37386cfc`).
- Navigator open overrides now keep nested registered window defaults. For example, overriding only `macos.titleBar.tintColor` keeps the other registered title-bar options. Pass `undefined` explicitly to clear an inherited value for one open. Arrays replace the registered array (#558).
- Use `@legendapp/spark/ui/split-view` for nested resizable panes and Table `onColumnResize` to persist a user's column width. Exercise nested `SidebarSplitView` resizing, especially if `onResize` feeds dimensions back into the component (#559).

The SecureStore original-import adapter remains held for verification and is not
included in 0.0.4.

## 0.0.5

Breaking: yes. macOS settings windows move from
`@legendapp/spark/settings/window` to `@legendapp/spark/ui/settings` (#561).

1. Change settings window imports and re-exports to the new path. Install
   `@legendapp/list` in the app if it is missing. Keep the window registration
   with `createSettingsWindowOptions()` and pass the registered `windowId`.
2. Replace the `pages` array and render callbacks with `SettingsPage` children.
   Keep each page's ID and title, and add an SF Symbol name as `icon`. Remove any
   `backgroundClassName`, `contentBackgroundClassName`, `contentMinWidth`,
   `sidebarMinWidth` and `estimatedItemSize` props from the window. Move any page
   actions into the page content.
3. Place rows in `SettingsSection` cards in place of `SettingsCard` and
   `SettingsRowGroup`. Change row `title` to `label` and put custom controls in
   the row's children in place of `control`. Built-in switch, select, segmented
   and image choice rows take the app's `value` and `onValueChange`.

**Before**

```tsx
import { SettingsRow, SettingsWindow } from "@legendapp/spark/settings/window";

<SettingsWindow windowId="settings" pages={[
  { id: "general", title: "General", render: () => <SettingsRow title="Theme" control={<ThemePicker />} /> },
]} />
```

**After**

```tsx
import { SettingsPage, SettingsRow, SettingsSection, SettingsWindow } from "@legendapp/spark/ui/settings";

<SettingsWindow windowId="settings">
  <SettingsPage id="general" title="General" icon="gearshape">
    <SettingsSection title="Appearance">
      <SettingsRow label="Theme"><ThemePicker /></SettingsRow>
    </SettingsSection>
  </SettingsPage>
</SettingsWindow>
```

Standalone forms can import `Switch` from `@legendapp/spark/ui` with a boolean
`value`, `onValueChange` and an accessibility label. Use
`Select variant="borderless"` on macOS and web.

Run `spark upgrade`, `spark doctor`, and the app's typecheck and tests. Rebuild
custom macOS hosts and check sidebar selection, scrolling between pages, and
settings value persistence after reopening the window.

- macOS driver flows isolate app state and reattach after the main React host
  reloads. Use the per-flow failure bundle to diagnose errors (#560).
- macOS packaging verifies the signed app's load paths, signing settings and
  bundle contents. Check apps with custom native dependencies using
  `bun run release:check <project-directory> <signed.app>` from the Spark
  source checkout. Local rebuilds keep the last complete output available until
  the new app is ready (#562).

## 0.0.6

Breaking: yes. macOS settings windows require `@legendapp/list` 3.3.4 or later in
the app's dependencies (#568). Upgrade the app's pin and lockfile if needed.

Settings pages now fit their content, and the sidebar and native window title
follow the visible page. The in-pane heading defaults to the page's `title`.
Pass a string to customize it, or `heading={false}` if the page already renders
its own heading. The sidebar and window still use `title`. The default in-pane
heading uses the SF title2 style (17/22 pt regular) so it stands apart from
13/16 pt semibold card section headers (#569).

**Before**

```tsx
<SettingsPage id="general" title="General" icon="gearshape">
  <GeneralHeading />
  <GeneralSettings />
</SettingsPage>
```

**After**

```tsx
<SettingsPage id="general" title="General" icon="gearshape" heading={false}>
  <GeneralHeading />
  <GeneralSettings />
</SettingsPage>
```

- Recheck settings rows that use fixed widths or spacing. Segmented controls
  using fit distribution size to their labels, and row and section spacing
  matches Journal (#563, #565, #566).
- Expo Constants reports the local computer name as `hostName` on macOS.
  Review consumers that expect a DNS hostname. macOS prebuild uses a bundled
  template, so template generation works offline. Installing Pods can still
  require network access (#563).
- The build output swap helper uses a full Xcode installation and its matching
  SDK. If Command Line Tools are selected, Spark looks for standard Xcode.
  Select a full installation with `DEVELOPER_DIR` on custom build hosts (#564).
- The Kitchen Sink driver answers Metro's `/status` probe during one-shot bundle
  tests. The app's Metro setup needs no change (#567).

Run `spark upgrade`, `spark doctor`, and the app's typecheck and tests. Rebuild
custom macOS hosts and verify startup, segmented controls, and that scrolling
and clicking the sidebar keep the visible page and native title in sync.

## 0.0.7

Breaking: yes. macOS settings windows require `@legendapp/list` 3.7.3 or later
in the app's dependencies (#571). Upgrade the app's pin and lockfile if needed.
Page jumps use Legend List's updated handling of temporary render pins.

`createSettingsWindowOptions()` now hides native titlebar text by default. The
in-pane `SettingsPage` heading carries the page title. Pass an explicit opt-out
to keep the native title visible (#570). Direct open and sidebar jumps to a
page, including a last page taller than the window, align the page heading with
the titlebar edge. That scroll correction is automatic.

**Before**

```tsx
options: createSettingsWindowOptions()
```

**After (keep showing the native title)**

```tsx
options: createSettingsWindowOptions({
  macos: { titleBar: { titleVisibility: "visible" } },
})
```

If the app already passes `titleVisibility: "hidden"` or relies on the in-pane
heading, no options change is required. Rebuild custom macOS hosts and confirm
that opening Settings to a long last page, and jumping there from the sidebar,
leaves the page heading at the titlebar edge.

Split-view pane recycling and the markdown cursor-over-overlay fix apply
automatically after a rebuild. The markdown change is the 1.1.1 patch already
registered for Spark 0.0.6 and later. `HotkeyCapture` media-key labels are
display-only; saved bindings do not change.

Run `spark upgrade`, `spark doctor`, and the app's typecheck and tests.

## 0.0.8

Breaking: no. This release adds printing, display details and file OS
integration, and TextInput focus, submission, length and text style props.

New APIs:

- `@legendapp/spark/printing` (macOS): the print panel, page setup and
  headless PDF export of text, HTML, PDF, window or view content (#285).
- `@legendapp/spark/displays` (macOS): display details (arrangement origin,
  notch safe area, refresh rate range, color space, EDR headroom) and change
  events with a computed difference (#324). `getDisplays()` in `/windows` and
  `onSystemEvent("displaysChanged")` are unchanged.
- `@legendapp/spark/files`: security-scoped bookmarks, Full Disk Access status,
  `coordinated: true` reads and writes, open with, file icons, thumbnails,
  Quick Look, extended attributes, quarantine and disk space, each with its own
  availability query (#231). Sandboxed apps that create bookmarks need the
  `com.apple.security.files.bookmarks.app-scope` entitlement.
- `TextInput` takes `onFocus`, `onBlur`, `onSubmitEditing`, `maxLength`,
  `autoFocus`, `variant="borderless"` and `color`/`fontSize` in `style`;
  padding insets the text and one line is centered at any height. Its ref
  (`TextInputRef`) adds `focus()` and `blur()`. On macOS,
  `macos.showFocusRing: false` hides the focus ring. On Windows, a style
  `color`, padding or `maxLength={0}` reports `E_UNSUPPORTED_PLATFORM` and
  `blur()` throws.

Behavior changes:

- macOS standalone Release builds use the stripped Release Hermes runtime.
  If you customize the JavaScript build phase, make it emit the Hermes source
  map to `SOURCEMAP_FILE`. Packaging verifies the map against the build and
  prints the private location under `.spark/packaging/` for symbolication.
  Keep the map private because it contains the app's full source.
- `/files` writes on a read-only volume now reject with `E_READ_ONLY`, and on a
  full volume or exhausted quota with `E_NO_SPACE`. They previously surfaced as
  `E_NATIVE` or `E_PERMISSION_DENIED`. The new printing `exportPDF` reports the
  same codes. On macOS, files, app, notifications, processes, system and PDF
  export failures that carry a Cocoa error without a more specific code now
  report the code of the POSIX error it wraps, for example `E_NOT_FOUND` instead
  of `E_NATIVE`. Review code that checks those codes, and
  add the new codes to any exhaustive `switch` over `SparkErrorCode`.

**Before**

```ts
try { await writeText(path, text); }
catch (error) { if (error instanceof SparkError && error.code === "E_NATIVE") showDiskError(); }
```

**After**

```ts
try { await writeText(path, text); }
catch (error) {
  if (error instanceof SparkError && (error.code === "E_READ_ONLY" || error.code === "E_NO_SPACE")) showDiskError(error.code);
}
```

- `TextInput` centers single-line text vertically at any height; Android
  single-line inputs used `textAlignVertical: "top"` and now use `"center"`.
  `style` padding insets the text inside the field: macOS ignored it, and web
  applied it around the input box, which now fills the frame.
- macOS Close and Settings shortcuts follow a keyboard layout that remaps keys
  while Command is held, such as Dvorak–QWERTY ⌘.
- The macOS sidebar keeps the inset AppKit sets for the titlebar and toolbar
  when unrelated props update, so rows no longer jump on selection changes.
- Native reuse now includes the app's patches for native packages, including
  pnpm-workspace.yaml patches and those at an owning workspace root. Editing
  such a patch rebuilds the native host instead of reusing a stale one.
- Packing the Expo Audio dependency recovers from a corrupt cached archive.
- Apps using `@legendapp/spark/markdown` should pin
  `react-native-enriched-markdown` to `1.2.0` and rebuild their native host.
  Carry any app-specific patch forward against Spark's new patch.

Run `spark upgrade`, `spark doctor`, and the app's typecheck and tests. Rebuild
custom macOS hosts for the new native modules and fixes.

## 0.0.9

Breaking: no

Existing apps need no source or configuration changes. Restart Metro after upgrading
and check that desktop startup on macOS skips the Windows CLI probes.

To add indexed search on macOS, import `FileFinder` from `@legendapp/spark/fff`
and rebuild the native runtime with `spark build --dev`. No separate dependency
is required. Keep one finder per workspace and await `finder.close()` on teardown.
Verify that editing a known file updates results after the watcher reports the change.

## 0.0.10

Breaking: no

On macOS, `FileFinder.create()` now resolves after the initial filesystem scan.
It rejects if the scan takes longer than 120 seconds. Content indexing and
watcher startup can still be in progress.

```ts
// Before
const finder = await FileFinder.create({ basePath });
if (!(await finder.waitForScan())) throw new Error("Scan timed out");
```

```ts
// After
const finder = await FileFinder.create({ basePath });
const files = await finder.fileSearch("index");
```

If your UI displays progress or lets users cancel during the scan, use
`FileFinder.create({ basePath, waitForScan: false })` to keep the previous
behavior. Keep `waitForIndexReady()` before changing index layers and
`waitForWatcher()` before edits that the watcher must observe.

Rebuild the native runtime with `spark build --dev`. Open a workspace and verify
that the first query finds a known file. If you opted out, check that progress
appears while a large folder is scanning and that closing it releases the finder.

## 0.0.11

Breaking: yes. Existing macOS Release apps using default MMKV storage may
need a data migration before deployment. Custom MMKV paths are unaffected.

### Check default MMKV storage before shipping

Some optimized builds stripped the native storage lookup. Check these paths
under `~/Library/Application Support/` for each affected bundle identifier.

| Build | Default store |
| --- | --- |
| Earlier builds that fell back to the bundle directory | `<bundle id>/mmkv` |
| Rebuilt apps and earlier builds that retained the lookup | `<bundle id>/Spark/mmkv` |

Quit the app and back up both directories. If the fallback contains live data,
migrate those stores in your app before opening MMKV on the new build.
Preserve store IDs, encryption keys and companion files. If both locations
contain data, resolve conflicts explicitly without overwriting either store.
Neither `spark upgrade` nor the 0.0.4 legacy directory migration moves this
sibling directory. If only the Spark location is in use, no move is needed.

Test an upgrade from your previous Release build with known values. Verify
that you can read them, write a new value and read both after relaunch.
Rebuild custom runtimes with `spark build --dev` and standalone apps with
`spark build` to pick up the native changes.

### Restored windows

If your app supplies a default size for a secondary window, users now keep their resized window on relaunch. Leave the options as they are to get that behavior. If the app must set the entire frame on each launch, supply a position with a connected display ID as well.

```ts
// Before, size alone could replace the restored dimensions.
const options = { macos: { restoreOnLaunch: true }, size: { width: 960, height: 720 } };
```

```ts
// After, explicitly replace the restored frame.
const options = {
  macos: { restoreOnLaunch: true },
  position: { displayId, x: 80, y: 80 },
  size: { width: 960, height: 720 },
};
```

A position alone moves the restored window without resizing it. Resize a secondary window, collapse its sidebar and relaunch. Check the restored frame and sidebar, then reopen the sidebar. If you override the frame, verify its position and dimensions.

### Optional windowless controller

Keep `mainWindow: { hidden: true }` if you might show the main window later. If your root renders `null` and opens documents in managed windows, you can use `mainWindow: { windowless: true }` under `macos.lifecycle` instead. This implies a hidden root. The logical ID remains `main`, but no native main window appears in `listWindows()` or accepts window operations. Startup plugins receive only `prepareApplication`.

Launch outside the test driver, which keeps an offscreen window. Close the last document and open another. Verify that the controller is still active and that no main window appears.

### Optional managed entry

Keep custom, Expo Router and mobile entries unchanged. To opt in from the previous blank TypeScript template, keep the project's `withDesktop` Metro configuration and replace the explicit registration in `index.ts`.

```ts
// Before
require("@legendapp/spark/runtime-entry");
if (!(globalThis as any).__THREADED_RUNTIME_ENV__) {
  const { registerRootComponent } = require("expo");
  registerRootComponent(require("./App").default);
}
```

```ts
// After
require("@legendapp/spark/app-entry").registerApp(() => require("./App").default);
```

Keep the app import inside the loader so secondary runtimes skip it. In
`desktop.config.json`, omitting `macos.expoModules` or using `"auto"` selects
direct registration when the production graph reaches no Expo package. If
the graph is unavailable, Spark keeps Expo. Set it to `true` to retain Expo,
or `false` to require direct registration and fail on Expo imports or an
unavailable graph. Development uses Expo unless you set it to `false`.

### macOS Release dependencies

Previously the default build linked Expo pods and installed Worklets even
when unused. Release builds can now omit Expo pods with direct registration
and omit unused Worklets independently. Required native dependencies keep
the relevant packages. If your native code depends on either outside the
detected graph, merge the relevant setting into `desktop.config.json`.

```json
{
  "macos": { "expoModules": true },
  "include": ["react-native-worklets"]
}
```

Run `spark analyze` and inspect `appEntry`, `expoNative` and, when installed,
`worklets` in `.spark/selection-report.json`. Launch a Release build and check
startup, workers, URL handling, text decoding and any Expo or Worklets features.
For search fields, test typing, clearing and submitting. For FFF, confirm a
known file appears after the initial scan.

## 0.0.13

### Upgrade a Bun desktop app

Change `"@legendapp/spark": "0.0.12"` to `"@legendapp/spark": "0.0.13"`
and run `bun install`. If Bun kept dependencies patched by an older SDK,
Spark now runs `bun install --force --frozen-lockfile` once at the workspace
root during desktop postinstall. Remove any app-specific retry for stale
Spark patches. Keep the normal desktop preparation hook.

Run `bun install --frozen-lockfile` again and check that Spark does not retry.
Run `spark doctor` and start the desktop app. If stale patches remain, stop
Metro, move the affected node_modules aside and reinstall from the updated
workspace lockfile.

## 0.0.12

### Upgrade desktop dependencies

Run `spark upgrade --dry-run`, review the proposed pins, then run
`spark upgrade`. The CLI replaces Spark's local archive pins with registry
versions. Keep the existing lockfile and commit the updated manifest and
lockfile together. Keep `spark-packages/` until you have checked that no
workspace, override or lockfile still references those archives.

For example, an existing Nitro override in `package.json` changes from
`"react-native-nitro-modules": "file:./spark-packages/react-native-nitro-modules-<sha256>.tgz"`
to `"react-native-nitro-modules": "0.37.0"`. The upstream version stays
the same even though the installed files change.

If a workspace or catalog owns Spark, update the owning manifest first.
Look for old Spark release URLs and `file:./spark-packages/` entries in
dependencies, overrides, resolutions and pnpm overrides. Match the new
starter pins for your platforms, including React Native macOS 0.83.2.
**Before the first build on any platform**, stop Metro and move the old
`node_modules` aside, including any hoisted installation at the workspace
root. Reinstall from the updated lockfile (for example, `npm ci` or
`bun install --frozen-lockfile`). Earlier Spark versions changed installed
files in place. An incremental install can keep those changes in Expo Font
and Keep Awake even when the upgrade reports success. Keep any local edits
backed up until you verify the clean installation.

Run `spark doctor` to check for old Spark patch records. If it lists stale
packages, check the paths for nested or hoisted installations you missed.
Spark stops development, build and packaging commands until those records
are gone. Direct Expo commands bypass this check.

### Review app patches

Desktop builds now prepare private copies in `.spark/macos/node_modules`
and `.spark/windows/node_modules`. A universal app prepares them when you
build for desktop. Spark leaves mobile and web dependencies alone, including
Expo Audio's Android notification artwork. Package-manager patches still
affect every platform sharing that installation.

Run `spark doctor`. Check existing patches for React Native macOS and
Lottie 7.3.8 first. If an app patch only enables Lottie's macOS pod, Spark
already includes that fix. Back up your patch, remove the duplicate file and
its package-manager entry, then reinstall. For patches that include custom
changes, run `spark patch <library>`, reapply only your changes in the
temporary directory, and run `spark patch <library> --done`. Keep the
generated patch under version control. Do not edit generated desktop copies.

### Verify the upgrade

Run `spark doctor` again, then rebuild each desktop runtime. Prepare once
online so Spark can cache the verified patches for installed optional
libraries. In a shared workspace, also launch the mobile app and check any
features that previously relied on a desktop patch. On macOS, verify menu
updates while a menu is open and check settings page titles while scrolling.
