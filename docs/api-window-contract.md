# Spark window API detail

Design appendix to the [full API proposal](./api-contracts.md). Implemented contract; platform validation status is recorded in [the implementation checklist](api-cleanup.md). Shared conventions and ownership rules in the main proposal take precedence.

## Canonical windows surface

### Identity and lifecycle

Use `/windows` for imperative operations, types, root context, hooks, and component registration. Remove `/windows/react`, `/windows/managed`, and `/windows/controls` after updating their in-repository callers in the same change. Internal files may separate responsibilities without exposing that organization as extra public import paths.

Every command identifies its target. Remove implicit main/frontmost defaults from the canonical contract. Main-window identity is explicit (`'main'`); `useWindowId()` reads the owning root and throws outside its provider. Focus does not determine ownership.

Named windows are singleton instances. Opening an existing live ID rejects `E_ALREADY_EXISTS`; showing/focusing an existing window is explicit. IDs may be reused after a window closes. Operations address the currently live window with that ID, not a historical instance. Listeners and close guards bind to an internal native instance token so they cannot attach to a later window reusing the ID. Commands still address the currently live ID.

The main window is host-created. Applications configure it through host configuration and manipulate it through the same live-window commands. `openWindow` does not recreate it.

On macOS, app-instance ownership is scoped to `CFBundleIdentifier`. A re-signed clone with a different bundle ID creates its own main window and uses separate Spark file storage even when its display name and `SparkProjectIdentifier` are unchanged. See [legacy storage migration](files.md#macos-clone-isolation-and-migration).

### Core types

The public types live in `packages/desktop-windows/src/types.ts`. Advanced macOS groups are described below.

```ts
type WindowId = string;
type DisplayId = string;
type Size = { width: number; height: number };

// Logical units relative to one display's top-left full-screen corner.
type WindowBounds = Size & {
  displayId: DisplayId;
  x: number;
  y: number;
};

type WindowKind =
  | { kind?: 'window'; parentId?: WindowId; modal?: false }
  | { kind: 'window'; parentId: WindowId; modal: true }
  | { kind: 'overlay'; parentId?: WindowId; modal?: never };

interface WindowAppearanceOptions {
  title?: string;
  appearance?: 'system' | 'light' | 'dark';
  titleBarStyle?: 'default' | 'overlay' | 'hidden' | 'borderless';
  backgroundColor?: string;
  transparent?: boolean;
  hasShadow?: boolean;
  alwaysOnTop?: boolean;
  resizable?: boolean;
  closable?: boolean;
  minimizable?: boolean;
  minSize?: Size | null;
  maxSize?: Size | null;
}

type WindowOpenOptions = WindowKind & WindowAppearanceOptions & {
  id: WindowId;
  component: string; // Registered React Native component name.
  props?: Record<string, unknown>; // JSON-serializable at this boundary.
  size?: Size;
  position?: { displayId: DisplayId; x: number; y: number };
  show?: boolean; // Defaults to true.
  showBehind?: WindowId; // macOS: show directly behind this window, unfocused.
  restoreBounds?: boolean; // Defaults to false.
  macos?: MacOSWindowOptions;
  windows?: WindowsWindowOptions;
};

type WindowUpdateOptions = WindowAppearanceOptions & {
  macos?: MacOSWindowUpdateOptions;
  windows?: WindowsWindowOptions; // Groups merge; lists of items replace.
};

interface WindowInfo {
  id: WindowId;
  kind: 'window' | 'overlay';
  title: string;
  parentId: WindowId | null;
  modal: boolean;
  visible: boolean;
  focused: boolean;
  minimized: boolean;
  maximized: boolean; // macOS zoomed / Windows IsZoomed. State changes arrive through boundsChanged.
  fullscreen: boolean;
  bounds: WindowBounds;
}

type CloseResult = { closed: true } | { closed: false; reason: 'vetoed' };

getWindowAvailability(): Availability;
openWindow(options: WindowOpenOptions): Promise<WindowInfo>;
getWindow(id: WindowId): Promise<WindowInfo>;
listWindows(): Promise<WindowInfo[]>;
setWindowOptions(id: WindowId, options: WindowUpdateOptions): Promise<void>;
setWindowBounds(id: WindowId, bounds: WindowBounds, options?: { macos?: { durationMs?: number } }): Promise<void>;
showWindow(id: WindowId, options?: { focus?: boolean; activate?: boolean }): Promise<void>;
hideWindow(id: WindowId): Promise<void>;
closeWindow(id: WindowId): Promise<CloseResult>;
minimizeWindow(id: WindowId): Promise<void>;
maximizeWindow(id: WindowId): Promise<void>;
unmaximizeWindow(id: WindowId): Promise<void>;
setWindowFullscreen(id: WindowId, fullscreen: boolean): Promise<void>;
centerWindow(id: WindowId, options?: { displayId?: DisplayId }): Promise<void>;
```

`openWindow` resolves when the native window/root exists, not when application data or layout finishes loading. A hidden opening (`show: false`) supports restoring chrome and mounting content before explicit presentation. The React navigator always loads its component before native creation. A failed loader remains retryable and leaves no native shell.

`setWindowOptions` validates all requested fields before applying them. No transactional promise across native setters is implied: native failure may leave partial changes; refresh `getWindow` to inspect state. Identity, parent/modal relationships, component, and initial props are immutable in this initial contract. Dynamic application data belongs to application state, not an implicit props-patching mechanism.

`closeWindow` waits for the actual close/veto decision. Missing windows reject `E_NOT_FOUND`; repeated calls while closing join the same decision. `showWindow` defaults to focusing the window within the app; it does not bring an inactive app forward. `activate: true` activates the app first (for tray, popover, menu-bar and dock-menu clicks) and requires focus; `activate: true` with `focus: false` rejects `E_INVALID_ARGUMENT`. Other state commands resolve when the requested state is reached or reject if the native operation fails. No successful return merely because a message was queued.

### Coordinates and display changes

Use display-relative logical units instead of an ambiguous global coordinate system. Both platforms expose top-left origins and downward-positive Y within the identified display. Bounds describe the outer window frame; content layout sizes remain a separate React concern.

```ts
interface DisplayInfo {
  id: DisplayId;
  persistentId: string | null;
  name: string;
  primary: boolean;
  size: Size;
  workArea: { x: number; y: number; width: number; height: number };
  scaleFactor: number; // Physical pixels per logical unit on this display.
}
getDisplays(): Promise<DisplayInfo[]>;
// Pointer position in the same display-relative logical units as bounds.
getCursorPoint(): Promise<CursorPoint>; // { displayId; x; y }
```

For a spanning window, the display containing the largest frame area is its owning display; use the primary display to break a tie. Negative local coordinates are allowed. Native adapters convert using the selected display's scale and orientation. Explicit commands targeting a disconnected display reject; restoration may fall back to the primary display and fit the window into its work area. Persisted bounds should record their coordinate format. Development data using the old format can be explicitly reset; no legacy coordinate conversion API is needed.

With no creation position, use the parent display or primary display and center in its work area. Explicit size and position take priority over `restoreBounds` for a new window. When macOS reopens a window through `macos.restoreOnLaunch`, `size` is the default for first use. Pass both `position` and `size` to replace the restored frame. A position alone moves the window without resizing it. On Windows `restoreBounds` also reopens a window maximized, with its earlier size to restore to. Runtime dimensions support 100–20000 logical units; positions support ±10,000,000. Null constraints reset to that range. Host configuration alignment is tracked as a separate remaining unit.

### Events and close guards

```ts
interface WindowEventMap {
  focusChanged: { windowId: WindowId; focused: boolean };
  boundsChanged: { windowId: WindowId; bounds: WindowBounds };
  visibilityChanged: { windowId: WindowId; visible: boolean };
  fullscreenChanged: { windowId: WindowId; fullscreen: boolean };
  closed: { windowId: WindowId };
}

addWindowListener<K extends keyof WindowEventMap>(
  id: WindowId,
  type: K,
  listener: (event: WindowEventMap[K]) => void,
  options?: { onError?: (error: SparkError) => void },
): Promise<AsyncRegistration>;

beforeWindowClose(
  id: WindowId,
  handler: () => boolean | Promise<boolean>,
  options?: { onError?: (error: SparkError) => void },
): Promise<AsyncRegistration>;
```

Listener registration is asynchronous: native acknowledgement binds the subscription to the current instance. Listeners receive future events only; no implicit initial snapshot. They stop when the identified live instance closes and do not attach to a later instance reusing its ID. Keep one close guard per live window initially: duplicate registration rejects `E_BUSY`; `true` allows close. A thrown/rejected/timed-out decision vetoes close and reports the failure through the framework's error reporting. The native deadline is 30 seconds; timeout reports `E_TIMEOUT` through `onError` (default `console.error`). Forced OS termination cannot be vetoed.

Close-guard removal stops the owner's callbacks immediately. A replacement requested while removal is pending waits for its native acknowledgement; competing replacements still reject `E_BUSY`. Failed removal remains retryable and keeps close requests vetoed. Spark retains one native dispatcher and event subscription until that window instance closes, so replacing owners never disables native protection. With no owner after successful removal, the dispatcher allows close requests automatically. These close requests still require a responsive JavaScript runtime and use the native 30-second deadline.

A future observable window-state hook must subscribe and obtain its snapshot without missing intervening changes. The imperative event API alone does not promise an atomic snapshot/event handoff.

### Preserve advanced macOS functionality

Use `macos` option groups, with named public types, for features that are genuinely AppKit-specific. Do not make these groups untyped escape hatches.

| Existing capability | Canonical home |
|---|---|
| Style masks | Translate ordinary bits to common booleans/title-bar options; keep native panel styles under creation-only `macos.panelStyle`. |
| Represented URL | `macos.representedUri`, nullable for clearing. |
| Subtitle | `macos.subtitle` (`NSWindow.subtitle`); an empty string removes it. |
| Window tabs | `macos.tabbing` (`NSWindow` tabbing): `mode` `automatic` (default; follows the user's "Prefer tabs" setting), `preferred` (always open as a tab) or `disallowed`, and `identifier`, the tab group a window may join. Each tab is an ordinary Spark window with its own `id`, `component` and `props`; AppKit adds Show Tab Bar, Show All Tabs and Merge All Windows to the Window menu. |
| Window level | `macos.level`; reject conflicting `alwaysOnTop` requests. |
| Content layout guide, title visibility, material/blending/state/tint, traffic lights | `macos.titleBar` group. |
| Toolbar style, items, titlebar controls | Typed `macos.toolbar` and `macos.titleBar.controls`. |
| Startup split-view shell | `macos.startupSplitView`, nullable for clearing; preserve pre-React rendering. `waitsForReady` keeps the shell until `SidebarSplitView` clears `startupPending`. |
| Shell restoration across launches | `macos.restoreOnLaunch`, separate from common saved bounds restoration. |
| Frame animation | `macos.durationMs` group on the single `setWindowBounds` operation, with explicit duration units; the group rejects `E_UNSUPPORTED_OPTION` on Windows rather than being silently ignored. There is no second macOS bounds export. |
| Blur and toolbar focus/text commands | Explicit targeted macOS operations under `/windows/macos`. |
| Finish window restoration | Application restoration coordinator operation, not an ordinary window setter. |
| Startup timing | Diagnostics entry point, not window options. |
| Display sleep prevention | `/system` power assertion; remove the duplicate window-manager convenience API. |

`MacOSToolbarItem` is a discriminated union of button, menu, popup, label, search, segmented and progress items. A popup item is an `NSPopUpButton` listing `options` (`{ value, label, symbol? }`, unique values) with the current `value` selected (`null` selects none); choosing an option emits `toolbarSelectionChanged`, and its optional `items` (action and separator entries only) follow the options after a separator, emit `toolbarMenuAction` and leave the shown value unchanged; a value change updates the existing item in place. A progress item is an `NSProgressIndicator`: `variant` `bar` (default) or `spinner`, optional `width`, and `value` from 0 to 1 for determinate progress (omitted or `null` animates as indeterminate); a value change updates the existing item in place. A button's `disabled` holds through AppKit's toolbar validation. Menu entries use the shared action/checkbox/separator/slider schema; this surface rejects submenus, shortcuts, semantic roles and image files. `addMacOSWindowListener` returns an acknowledged registration for typed title-bar, toolbar, search and menu events; slider actions carry a numeric value. Search focus may optionally replace its text, including an empty string. Segmented values may be empty strings; `null` represents no selection.

Use `/app` events `windowOpened` and `windowClosed` for application-wide registry changes across reused IDs. `usePrimaryWindowLifecycle` uses those events and initializes once per owning ID under React Strict Mode. Instance-specific listeners belong to `/windows`.

`/windows/macos` exposes `setWindowBlur`, `focusToolbarSearch`, `setToolbarItemText` and `addMacOSWindowListener`; animated bounds are an option group on the portable `/windows` `setWindowBounds`, not a second export. `/app` owns `finishWindowRestoration`; `/diagnostics` owns startup timing. The old window-manager, window-controls and React-only import paths are removed without aliases.

### Title bar on Windows

A window with `windows` options has a title bar that Spark draws in WinUI's look: the app's icon and [menus](menus.md#application-menus-on-windows), controls, the title, a toolbar and the system's own caption buttons. An empty object is enough. A window without them keeps the system's title bar. The main window takes them from [`desktop.config.json`](configuration.md), or from `setWindowOptions('main', { windows: {} })`, which makes a window that already shows blink once.

```ts
import { openWindow } from '@legendapp/spark/windows';
import { addWindowsWindowListener, focusToolbarSearch } from '@legendapp/spark/windows/windows';

await openWindow({
  id: 'editor', component: 'Editor', title: 'Report.md',
  windows: {
    titleBar: { subtitle: 'Edited', controls: [{ id: 'share', label: 'Share', symbol: 'square.and.arrow.up' }] },
    toolbar: { items: [{ id: 'find', type: 'search', placeholder: 'Find' }] },
  },
});
const listener = await addWindowsWindowListener('editor', event => {
  if (event.type === 'titleBarAction' && event.controlId === 'share') console.log('Share');
});
await focusToolbarSearch('editor', 'find');
await listener.remove();
```

| Option | Meaning |
|---|---|
| `titleBar` | `subtitle`, `controls` and `titleVisibility`, as in `macos.titleBar`. |
| `toolbar` | `items` and `visible`, as in `macos.toolbar`. |
| `menuBar` | `false` leaves the menus out, as in a settings window. Their shortcuts still work. With nothing else in the bar it is 32 px high instead of 48. |
| `backdrop` | `mica` (default) shows through wherever the app draws nothing. A window with a `backgroundColor` has that color instead, unless it asks for `mica`. |

- Items and events have the same shapes as on macOS. A slider in a toolbar menu is a submenu of values. A control whose `symbol` Windows has no picture for shows its `label`.
- In a narrow window the menus share one button, and what doesn't fit is cut off before the caption buttons.
- The options reject `E_UNSUPPORTED_OPTION` on other platforms, for overlays, and with a `titleBarStyle` other than `default`.
- A window keeps its Spark title bar until it closes, also after a JavaScript reload.
- On Windows the component of a window that `openWindow` opened also gets a `sparkWindowId` prop, by which Spark finds the window's title bar and colors.

### React registration and navigation

Retain `createWindowsNavigator` with these semantics:

- Exactly one of `component` or `loadComponent` per entry.
- `id` in registration; callers cannot override identity in `open`.
- `open(name, { props, options })` infers props from that named component.
- `options` excludes identity, registered component and props; native component names stay internal to registration.
- On each open, option objects merge recursively with the registered defaults, including `macos`, `windows`, `titleBar` and `toolbar`. Arrays such as toolbar items replace the registered array. Omitted keys inherit the registered value. An explicit `undefined` omits that key and its registered value from this open, including entire option groups. Required fields in the merged options still undergo validation. Registration defaults apply again on subsequent opens.
- `close(name)` returns the same `CloseResult` as imperative close.
- `getId(name)`, `prefetch(name)`, and `show(name)` remain simple conveniences.
- Distinguish named singleton windows from any future multi-instance navigator explicitly.
- `useWindowId()` requires a provider and reports the actual root owner.
- Focus/close hooks use fresh handlers and dispose on root changes/unmount.

Example of the intended consumer experience:

```tsx
import { createWindowsNavigator, useWindowId } from '@legendapp/spark/windows';

const windows = createWindowsNavigator({
  editor: {
    id: 'editor',
    component: Editor,
    options: { title: 'Editor', size: { width: 960, height: 720 } },
  },
});

await windows.open('editor', { props: { documentId: 'notes' } });
await windows.show('editor');
const result = await windows.close('editor');
```

Type-level acceptance: `documentId` is checked against `Editor` props, required props cannot be omitted, and an identifier override fails compilation. Separate roots still do not inherit arbitrary React providers; the navigator must not imply that they do.
