# Windows

Exports: `@legendapp/spark/windows`, `/windows/macos`, `/windows/windows`, `/diagnostics`, `/displays`. Main window is host-created with ID `'main'`; everything else is opened by your code.

## Rules

- Every command takes an explicit window ID. There is no implicit "frontmost" or "main" default; focus never decides ownership.
- On macOS, launch forwarding is scoped to the bundle ID. A re-signed clone with a changed `CFBundleIdentifier` opens its own instance and uses separate Spark file storage; keep the generated default-bundle metadata for safe legacy migration.
- Named windows are singletons. `openWindow` on a live ID rejects `E_ALREADY_EXISTS`; call `showWindow(id)` for an existing window. IDs can be reused after close.
- `openWindow` resolves when the native window and root exist, not when your data has loaded. Use `show: false` to mount content first, then `showWindow`.
- macOS: `showBehind: id` shows the new window directly behind another one without focusing it, for example when restoring several windows. It opens in front, still without focus, while that window is hidden.
- Props passed at open are JSON-serializable and immutable. Put changing data in app state, not in window props.
- Each window is a separate React root. It does not inherit React providers from another window: wrap each registered component with the providers it needs.
- `useWindowId()` throws outside a Spark window root.
- Use `createWindowsNavigator` for typed registration: props are checked against the component and identity cannot be overridden at `open`.
- Coordinates are logical units relative to one display's top-left corner (`displayId` + `x`/`y`). Bounds are the outer frame.

## Bringing a window forward

`showWindow(id)` focuses the window inside the app but does not bring an inactive app forward. Tray, popover, menu-bar and Dock-menu clicks do not activate the app, so from those handlers pass `activate: true`:

```ts
import { showWindow } from '@legendapp/spark/windows';

// From a tray / popover / menu-bar / Dock-menu click:
await showWindow('main', { activate: true });
```

Do not write `activate().then(() => showWindow(id, { focus: true }))`; use the option. `activate: true` with `focus: false` rejects `E_INVALID_ARGUMENT`.

## Open, show and close

```tsx
import type { ReactNode } from 'react';
import { createWindowsNavigator } from '@legendapp/spark/windows';

declare function Editor(props: { documentId: string }): ReactNode;

const windows = createWindowsNavigator({
  editor: { id: 'editor', component: Editor, options: { title: 'Editor', size: { width: 960, height: 720 } } },
});

export async function openEditor(documentId: string) {
  await windows.open('editor', { props: { documentId } });
}
export async function closeEditor() {
  const result = await windows.close('editor');
  if (!result.closed) console.log('Close was vetoed');
}
```

## Close guards and events

- `beforeWindowClose(id, handler)` vetoes close when the handler returns `false`, throws, or takes longer than 30 s (10 min on Windows). One guard per live window; a second registration rejects `E_BUSY`.
- `addWindowListener(id, type, listener)` is async and binds to the current native instance; it delivers future events only (no initial snapshot) and stops when that instance closes. For app-wide open/close across reused IDs use `/app` events `windowOpened` / `windowClosed`.
- For "open the main window once, reopen on Dock click" use `createPrimaryWindowLifecycle` / `usePrimaryWindowLifecycle` rather than hand-wiring `reopen`.

```ts
import { beforeWindowClose } from '@legendapp/spark/windows';

declare function hasUnsavedChanges(): boolean;
declare function confirmDiscard(): Promise<boolean>;

const guard = await beforeWindowClose('editor', async () => !hasUnsavedChanges() || await confirmDiscard());
// When the owner goes away:
await guard.remove();
```

## Title bar on Windows

`windows: {}` in `openWindow`, `setWindowOptions` or `window` of `desktop.config.json` replaces the system's title bar with one in WinUI's look that has the app's menus, over a Mica backdrop. Without it a window keeps the system's. `windows.titleBar` (`subtitle`, `controls`, `titleVisibility`) and `windows.toolbar` (`items`, `visible`) take the same shapes as under `macos`; `menuBar: false` leaves the menus out and `backdrop: 'none'` turns Mica off. `/windows/windows` has `addWindowsWindowListener`, `focusToolbarSearch` and `setToolbarItemText`. The options reject `E_UNSUPPORTED_OPTION` on macOS, so choose with `Platform.OS`. Leave the root view's background transparent for Mica to show.

## macOS-only options

AppKit features live in typed `macos` groups (`macos.titleBar`, `macos.toolbar`, `macos.level`, `macos.restoreOnLaunch`, `macos.startupSplitView`, `macos.representedUri`, `macos.subtitle`, `macos.tabbing`) and in `/windows/macos` (`setWindowBlur`, `focusToolbarSearch`, `setToolbarItemText`, `addMacOSWindowListener`). On Windows a requested `macos` behavior that the target cannot honor rejects `E_UNSUPPORTED_OPTION`; it is never silently ignored. Animated frames use `setWindowBounds(id, bounds, { macos: { durationMs } })`; there is no separate animate call.

Plain toolbar buttons do not support `width` or `monospacedDigits`; these keys reject `E_UNSUPPORTED_OPTION`. Width is available on menu, popup, label, search and progress items. A `popup` toolbar item is an NSPopUpButton showing the current `value` from `options` (`{ value, label, symbol? }`, like segments); choosing one emits `toolbarSelectionChanged`, and its optional `items` (actions and separators) follow a separator and emit `toolbarMenuAction` while the popup keeps its value. Use it for pickers such as a branch picker. A `progress` toolbar item takes `value` (0 to 1; omit or `null` for indeterminate) and `variant: 'bar' | 'spinner'`; send new values in ordinary toolbar updates, which change the indicator in place. `macos.subtitle` sets the line under the title (`''` removes it). `macos.tabbing: { mode: 'preferred', identifier: 'review' }` opens windows with that identifier as native tabs of one window (`automatic` follows the user's setting, `disallowed` never tabs); each tab is a separate window id with its own props, so open one window per document. `toolbar.items` creates a toolbar, so combining it with `visible: false` rejects; hide the toolbar in a separate update without `items`. `macos.restoreOnLaunch` applies only to secondary windows and rejects for `main`, which the host creates. Lifecycle and focus hooks reject unknown option keys before subscribing.

`macos.startupSplitView` is an optional pre-React placeholder. When the native split-view backend is pruned, the window uses ordinary content until React mounts. With `waitsForReady: true` the placeholder stays until the window's `SidebarSplitView` clears `startupPending` (see [ui.md](ui.md)).

Per-window appearance is a window option (`appearance: 'system' | 'light' | 'dark'`). Content that should show a native material through needs a transparent React background.

`macos.titleBar.tintColor` (`'#RRGGBBAA'` or `{ light, dark }`) lays a color over the titlebar `material` and follows the window's effective appearance; alpha below `ff` keeps the blur showing through. Without `material` in the same call it uses `titlebar`; with `material: 'none'` it is rejected. `blendingMode` and `materialState` need a `material` other than `none` or `glass` (or a `tintColor`) in the same call, or validation throws.

`/diagnostics` exposes `getStartupTiming()`; `finishWindowRestoration()` lives in `/app`.

## Display details

`getDisplays()` in `/windows` is the portable geometry list. `/displays` (macOS only; Windows reports `unsupported-platform`) adds arrangement `origin`, notch `safeArea`, `refreshRate` (`{ minimum, maximum, variable }`), `colorSpace` and `edrHeadroom`, and reports changes with a computed difference. Native observation runs only while a listener holds it. `onSystemEvent('displaysChanged')` in `/system` stays the payload-free signal; the two streams never reach each other.

```ts
import { addDisplayListener, getDisplayAvailability, getDisplayDetails } from '@legendapp/spark/displays';

if (getDisplayAvailability().available) {
  const displays = await getDisplayDetails();
  const registration = await addDisplayListener(({ added, removed, changed }) => console.log(added, removed, changed));
  await registration.remove();
}
```

## Platforms

macOS: shipped. Windows: development builds only; the same commands exist, `macos` groups reject and `windows` groups work. Mobile/web: not covered; do not call `/windows` from shared mobile code.

Portable window chrome applies first; explicit `macos` fields then override the
corresponding settings, including `macos.level` over `alwaysOnTop`. Contradictory
settings inside a group still reject, such as `toolbar.visible: false` with
`toolbar.items`, or `titleBar.material: 'none'` with a tint. AppKit validates
requested titlebar/toolbar/menu symbols before applying the macOS chrome;
missing symbols reject `E_INVALID_ARGUMENT` rather than showing a text fallback.
