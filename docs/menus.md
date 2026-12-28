# Menu contracts

Spark menu items use discriminated `type` values and stable IDs. `label`, `disabled`, `hidden`, `checked`, and accelerator strings have the same meaning across surfaces. The shared model includes actions, checkboxes, separators, submenus, semantic native roles and numeric sliders. Each surface supports an explicit subset; unsupported requested items/options reject before native changes. IDs are unique across the complete tree, including hidden entries. Hidden newly created items are omitted; targeted native items receive a hidden override; disabled ancestors disable selection of their descendants.

Menu images distinguish `{ type: 'symbol', name }` from `{ type: 'image', path }`. An image path is an absolute local native path or local file URL. Support depends on the surface and target. Sliders use numeric min/max/value fields and typed change events, rather than encoding values in IDs.

## Context menus

```ts
import { showContextMenu } from '@legendapp/spark/context-menu';
const result = await showContextMenu({
  windowId: 'main',
  position: { x: 30, y: 80 },
  items: [
    { type: 'action', id: 'open', label: 'Open' },
    { type: 'checkbox', id: 'pinned', label: 'Pinned', checked: true },
    { type: 'separator' },
    { type: 'action', id: 'delete', label: 'Delete', disabled: true },
  ],
});
if (!result.canceled) console.log(result.itemId);
```

Coordinates are logical units from the top-left of the explicit owner's content area. Focus does not select the owner. Empty menus return `{ canceled: true }`; a missing owner rejects `E_NOT_FOUND`. On macOS an active popup rejects concurrent requests with `E_BUSY`; on Windows a new menu takes the place of the open one, whose request returns `{ canceled: true }`. Selection returns `{ canceled: false, itemId }`; unknown or disabled native selections reject `E_INVALID_DATA`.

Context menus currently support actions, checkboxes and separators, plus hidden/disabled flags. Submenus, roles, sliders, icons and shortcuts reject as unsupported on this surface. macOS shows an AppKit menu and Windows a WinUI one in the window's light or dark colors, each with the system's keyboard navigation and dismissal. `getContextMenuAvailability()` is safe without an installed native module and is separate from opening a menu.

Toolbar popup adapters are still being converted to this shared model.

Tray menus use this model for actions, checkboxes, separators and submenus. Tray menu icons, shortcuts, roles and sliders reject until that surface implements them. See [tray ownership and updates](desktop-integrations.md#tray--menu-bar-items).

Dock and taskbar menus now use shared items with explicit OS entry points. See [system integration](system.md) for supported items and ownership.

## Application menus

```ts
import { createMenu } from '@legendapp/spark/menus';
const menu = await createMenu({
  id: 'editor',
  items: [{
    type: 'submenu', id: 'file', label: 'File', target: { menu: 'file' },
    items: [{ type: 'action', id: 'open', label: 'Open…', shortcut: 'CmdOrCtrl+O' }],
  }],
  onAction: event => { if (event.itemId === 'open') openDocument(); },
});
await menu.update({ items: [] });
await menu.remove();
```

Top-level items are submenus. Contributions merge by stable IDs, never labels. Later owners override matching items; updating an owner moves it to the end of precedence, which lets a focused document publish its commands. Removing it restores earlier contributions and native items. Arrays replace the owner's complete contribution. Use `target: { id }` to bind an existing item under a different callback ID; the original target ID remains its anchor for subsequent contributions. `target: { menu: 'app' | 'file' | 'edit' | 'view' | 'window' | 'help' }` selects a native root. A native root keeps its own title, which the system localizes; the label names only a root Spark creates when it is missing, and a later owner's label then retitles it. `placement: { before: target }` or `{ after: target }` positions relative to a sibling. Missing item/placement targets reject `E_NOT_FOUND`, retaining the previous publication. Remove dependent contributions before a root they explicitly target.

On macOS, `target: { role: 'copy' }` locates a native command regardless of localization. An action targeting a role dispatches to its JavaScript owner. A `type: 'role'` item keeps native responder-chain behavior; it does not emit a JavaScript action. Roles include document commands, editing, application visibility and window commands. The services role must target the existing native services submenu. Symbol/local-image icons are supported. Images reject on Windows; the rest works as described [below](#application-menus-on-windows). Sliders are reserved for toolbar popup menus.

Native publication is acknowledged before creation/update resolves. Publication is serialized across owners; callbacks are scoped to a unique registration, filtered to enabled visible actions, and stopped immediately on removal. Removal joins pending work and permits retry after failure. Duplicate owner IDs reject `E_ALREADY_EXISTS`. There is no public native bridge, global clear-all function or separate unowned action listener.

`useMenu({ id, items, onAction?, onOpen?, onClose?, onError?, onCleanupError? })` returns loading, ready (with `menu`) or error state. Keep the `items` array stable when its structure has not changed. Callback changes use the latest committed callback without republishing. Unmount disposes even a registration that finishes late; remount waits for the old hook lifetime to finish cleanup. Cleanup failures are reported through `onCleanupError(error, menu)` so the owner can retry; otherwise they go to `onError` or the console. The hook is exported alongside `createMenu` because Spark assumes React Native.

### Application menus on Windows

The same contribution makes a Windows menu bar. A window with [`windows` options](api-window-contract.md#title-bar-on-windows) has it in its title bar. Of the windows with the system's title bar, the one that was active last has it below. An app that publishes no menus has no bar.

- Spark adds the commands every Windows app has: File has Close window and Exit, Edit has the editing commands, View has Full screen and Help has About. File and Edit come first and Help last, also when an app places them elsewhere.
- Windows has no app menu. Of its items, About and the ones beside it go to Help, as do those that mention updates. The others go to the end of File, beside Settings.
- `Cmd` in a shortcut is `Ctrl`. `target: { role }` puts an item in a role's place with its Windows shortcut, such as `Ctrl+,` for `settings`.
- Role items run Windows' own command in the window whose menu was used: `close`, `minimize`, `zoom`, `toggleFullscreen`, `about`, `quit` and the editing commands. Roles without one, such as `hide` and `services`, are left out.
- An item with `alternate` is an item of its own, because Windows menus don't change while a key is held.
- Separators at the ends and beside each other are left out, and so are empty submenus.
- Spark chooses the letters for the keyboard, which show after Alt.

A shortcut from [`registerShortcut`](sdk.md#menus-and-shortcuts) comes before a menu item's. A text field with the keyboard keeps the keys it needs itself, such as `Ctrl+A`, unless `registerShortcut` took them.

### macOS application-menu features

Application-menu checkboxes accept `checked: true | false | 'mixed'`; mixed state renders
AppKit's dash. Action, checkbox and role items accept `alternate: true`: AppKit folds the
item into the command before it and shows it while the user holds the alternate's
modifiers. Creation rejects `E_INVALID_ARGUMENT` unless, ignoring hidden items, the
previous sibling is a non-alternate action, checkbox or role with the same shortcut key
and different modifiers (for example `Cmd+O` / `Cmd+Alt+O`). Neither item may use
`target` or `placement`, because AppKit folds only adjacent items. When neither has a
shortcut, the alternate gets the Option modifier. Other menu surfaces reject `alternate`
and `'mixed'` with `E_UNSUPPORTED_OPTION`.

AppKit withholds a key equivalent, without any error, while another menu-bar item with a
different action has it. A published shortcut therefore takes over from a host menu item:
the template's View ▸ Show Sidebar uses `Ctrl+Cmd+S`, so a Spark item with that shortcut gets
it and Show Sidebar shows none until the menu is removed. When another published item has the
shortcut under a different action (a `type: 'role'` item, for example), publication rejects
`E_BUSY` naming that item and keeps the previous publication. Published action and checkbox
items share one action, so when two of them use the same shortcut AppKit shows it on both
and the key runs at most one of them.

A shortcut with Shift and a letter is published as AppKit's uppercase key equivalent (`Cmd+Shift+N`
becomes `N` with Command and Shift), so it matches only the shifted press. A lowercase key
equivalent with a Shift mask matches hardware input correctly, but a key event made with
`+[NSEvent keyEventWithType:…]` (the test driver's, and automation's) is matched by its characters:
it would run on Command-N and do nothing on Shift-Command-N.

`createMenu` and `useMenu` accept `onOpen(event)` and `onClose(event)`. Their
`MenuLifecycleEvent` contains `menuId`, the contributed submenu item's ID (including
nested submenus), not the registration's owner ID. Events are scoped to the current
registration and delivered only for enabled, visible submenus after publication.
For a shared submenu, the latest contribution requesting lifecycle callbacks receives
events; a later contribution without callbacks preserves that observer.
Removal immediately stops events, including when native cleanup fails. Callbacks
cannot synchronously change the native menu before it opens; publish dynamic items
with `menu.update` before opening. Hook callback changes use the latest committed
handler; adding or removing all lifecycle observation replaces the owned registration.

On macOS, a root submenu with `target: { menu: 'help' }` also becomes AppKit's Help menu,
so its search field finds the application's menu commands. The label may be localized;
identification uses the semantic target. Removing the contribution restores the host's
prior Help menu. On Windows the same contribution merges into the Help root like any
other semantic root, without search.

```ts
const menu = await createMenu({
  id: 'advanced',
  items: [{
    type: 'submenu', id: 'help', label: 'Help', target: { menu: 'help' },
    items: [{ type: 'action', id: 'guide', label: 'User Guide', icon: { type: 'symbol', name: 'book' } }],
  }],
  onOpen: ({ menuId }) => console.log('Opened', menuId),
  onClose: ({ menuId }) => console.log('Closed', menuId),
});
```

`getMenuAvailability(feature?)` accepts the `MenuFeature` values `alternates`,
`lifecycle`, `helpSearch`, `mixedState`, `icons` and `hiddenItems`. macOS supports all
six when the native module is installed. Windows supports `alternates`, `mixedState` and
`hiddenItems`; the other three report `{ available: false, reason: 'host-restriction' }`.
There icons and lifecycle callbacks reject `E_UNSUPPORTED_OPTION`, and a Help-targeted
submenu is accepted without search. Without a feature, the query reports base menu
availability. A missing native module reports `missing-module` and creation rejects
`E_MODULE_UNAVAILABLE`; other platforms report `unsupported-platform` and reject
`E_UNSUPPORTED_PLATFORM`.

Windows Jump Lists are `createTaskbarMenu` in [system integration](system.md).
