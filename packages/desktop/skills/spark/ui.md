# UI components

Exports: `@legendapp/spark/ui`, `/ui/uniwind`, `/ui/classnames`, `/ui/search`, `/ui/sidebar`, `/ui/split-view`, `/ui/swipe`, `/ui/glass`, `/ui/symbol`, `/ui/progress`, `/ui/popover`, `/ui/table`, `/ui/sheet`, `/ui/windows`, `/ui/settings`, `/webview`, `/markdown`, `/html`.

## Rules

- Use ordinary React Native views and text for layout. Spark's UI exports are a small set of native controls, not a component library.
- `Button`, `TextInput`, `Select` and `SegmentedControl` (from `/ui`, or `/ui/uniwind` for className styling) render native AppKit controls on macOS, controls drawn as WinUI on Windows, and work on iOS/Android/web through Expo UI or React Native.
- `Checkbox` (`value`/`onValueChange`, string label children) is macOS, Windows and web; check `getControlAvailability('checkbox')`. `Button variant="disclosure"` (requires `expanded`) is macOS, Windows and web only. `RadioGroup` (`options`/`value`/`onValueChange` like Select, `orientation` `vertical`/`horizontal`, `size` `regular`/`small`/`mini`) is macOS (`NSButton` radios), Windows (one size) and web only; check `getControlAvailability('radio-group')`. On macOS and Windows, buttons and checkboxes size themselves; give no fixed width unless you want one.
- `Button` takes `symbol` (an SF Symbol before the title, or its Segoe Fluent icon on Windows) and `size` (`regular`/`small`/`mini`; web shows smaller text). iOS and Android report `E_UNSUPPORTED_PLATFORM` for both, and web for `symbol`, and render the disabled fallback; a symbol the system lacks reports `E_NOT_FOUND`.
- `Switch` takes a boolean `value` and `onValueChange`. It uses the platform React Native switch, including `NSSwitch` on macOS. Label it with `accessibilityLabel`.
- `Select variant="borderless"` removes the bezel on macOS, Windows and web. iOS and Android report `E_UNSUPPORTED_PLATFORM` and show the current value in a disabled fallback.
- `SegmentedControl` takes `size` (`regular`/`small`) and `distribution` (`fit`/`fill`). `Sidebar` takes `listStyle="plain"` for lists inside content and `"inset"` for rounded selection over a clear background.
- `TextInput` is single-line unless `multiline` (an `NSTextView` on macOS; Return inserts a newline) and takes `placeholder`. It is either controlled (`value`) or uncontrolled (`defaultValue`), never both; switching needs a remount.
- `TextInput` takes React Native's `onFocus`, `onBlur`, `onSubmitEditing` (single-line Return, keeps focus), `maxLength`, `autoFocus` and `color`/`fontSize` in `style`; padding insets the text and one line is centered at any height. Its ref (`TextInputRef`) adds `focus()`/`blur()`. `variant="borderless"` drops the bezel and background so a `style` border is the only border. On macOS, `macos.showFocusRing: false` hides the focus ring; other platforms reject `macos`.
- `Select`/`SegmentedControl` never auto-select the first option when `value` is missing. Values are unique strings.
- Invalid props throw during render; runtime problems go to `onError` (default `console.error`). Spark never inserts error text into your UI.
- Specialized views (`TextInputSearch`, `Sidebar`, `SidebarSplitView`, swipe actions, `GlassView`, `SFSymbol`, `ProgressIndicator`, `Popover`, `Table`, `Sheet`) work on macOS and Windows. Elsewhere they render plain view content and report through `onError`. `TextInputSearch`, `SFSymbol` (`expo-symbols`) and `GlassView` (`expo-glass-effect`, iOS 26) also work on iOS. Check their `get*Availability()` before advertising the feature.
- On Windows, `Sidebar` and `Table` need the optional peer `@legendapp/list` 3.7.3 or later. The content of popovers, sheets and dialogs only sees React contexts from outside the nearest `WindowProvider`, and none of the app's without one. A `WindowProvider` fills its parent there, so wrap the window's whole content. `SwipeActions` is a right-click menu there.
- `/ui/windows` (Windows only) has the pieces for your own controls: `useWindowsTheme`, `useWindowsColors`, `windowsType`, `windowsRadius`, `Icon`, `Press`, `Slider`, `Spinner`, `TabScope`, `Dialog`, `presentDialog(windowId, canceled, close => element)`, `handlesKeys`, `holdKeys`, `getPressedModifiers`. Use it in `.windows.tsx` files.
- `Sidebar`'s `windows` option (Windows only, rejected elsewhere) takes `dragSource`, `onRowKeyDown` (F2, Delete) and `selectionFollowsFocus`.
- `ProgressIndicator` (`/ui/progress`) is `NSProgressIndicator`: `variant` `bar`/`spinner`, `size` `regular`/`small` (spinners also `mini`), `value` 0 to 1 (omit or `null` for indeterminate). Give a bar a width. For toolbar progress use a `progress` toolbar item instead.
- `Popover` (`/ui/popover`) is `NSPopover` on macOS and stays inside its window on Windows, with React `content` anchored to its children or to `anchorRect` (e.g. a text selection). `visible` is controlled; set it false in `onClose` (AppKit closed it). `edge` `bottom`/`top`/`leading`/`trailing`, `behavior` `transient`/`semitransient`/`applicationDefined`. Give the content a width.
- `Table` (`/ui/table`) is `NSTableView` on macOS, with a header: `columns` (`id`, `title`, optional `width`/`minWidth`/`maxWidth`, `alignment`, `monospacedDigits`, `secondary`) and `rows` of `{ id, values }` (text cells by column ID). Only visible rows get cells. Selection like `Sidebar` (`selectedId` or `selectedIds`, required `onSelectionChange({ id, ids })`), plus `onDoubleClick({ id })`, `onColumnResize({ id, width })` for header drags, `headerVisible`, `alternatingRows`, `rowHeight`. No sorting or custom cells.
- `Sheet` (`/ui/sheet`) is a sheet on the current window (on Windows a card over the dimmed window) hosting React children (forms). `visible` is controlled; Escape calls `onCancel` and never closes it by itself. Give the content a size. The content stays mounted until the close animation ends. For one text field use `showPrompt` instead.
- `SplitView` (`/ui/split-view`, macOS and Windows) hosts any number of React panes with `panes=[{ id, content, initialSize?, minSize?, maxSize? }]`. Use `orientation="horizontal"` (default, left to right) or `"vertical"` (top to bottom), and `dividerStyle="thin" | "thick" | "paneSplitter"`. `onResize(sizes)` reports sizes in points, in pane order. You can nest it inside another `SplitView` or a `SidebarSplitView` detail pane. Persist sizes in the app if needed. Other platforms report `E_UNSUPPORTED_PLATFORM` and lay out static panes.
- `SidebarSplitView` takes optional `list` (Mail's middle column) and `inspector` (a trailing, collapsible inspector item) panes; control the inspector with `inspectorCollapsed` + `onInspectorCollapsedChange`, which, like the sidebar's, reports only native toggles.
- `Sidebar`'s `selectedId` is controlled and `onSelectionChange` is required.
- `Sidebar` trees: data `children` or `SidebarItem` `parentId` nest rows; `group` makes a source-list section header (never selectable, Show/Hide on hover); `count` is a trailing count in secondary digits (not a capsule). `collapsedIds` applies when its value changes and `onExpandedChange({ id, expanded })` reports the user's toggles. `onDoubleClick({ id })` reports double-clicks. Pass `selectedIds` instead of `selectedId` for ⌘/⇧ multiple selection; `onSelectionChange` then reports `{ id, ids }`.
- Layout follows `direction: 'rtl'` on macOS controls.
- Mobile apps using `Button`/`Select` install optional peer `@expo/ui`. `@expo/ui@55.0.17`, matching Expo SDK 55.

```tsx
import { Button, Select, TextInput } from '@legendapp/spark/ui';
import { useState } from 'react';
import { View } from 'react-native';

export function Preferences() {
  const [title, setTitle] = useState('');
  const [theme, setTheme] = useState('light');
  return (
    <View>
      <TextInput value={title} onChangeText={setTitle} accessibilityLabel="Title" />
      <Select options={[{ label: 'Light', value: 'light' }, { label: 'Dark', value: 'dark' }]} value={theme} onValueChange={setTheme} accessibilityLabel="Theme" />
      <Button onPress={() => console.log(title, theme)}>Save</Button>
    </View>
  );
}
```

## Settings windows on macOS and Windows

Use `@legendapp/spark/ui/settings` with `@legendapp/list` 3.7.3 or later installed. Register a hidden window with `createSettingsWindowOptions()` and pass the registered `windowId` to `SettingsWindow` (also exported as `VirtualizedSettingsWindow`). On macOS the sidebar scrolls the shared list and follows its current page; Windows shows one page at a time. Use `defaultPageId` or `selectedPageId` with `onSelectionChange`. Other platforms throw `E_UNSUPPORTED_PLATFORM` on render.

```tsx
import { useState } from 'react';
import { SettingsPage, SettingsSection, SettingsSwitchRow, SettingsWindow } from '@legendapp/spark/ui/settings';

export function Preferences() {
  const [wrap, setWrap] = useState(false);
  return (
    <SettingsWindow windowId="settings">
      <SettingsPage id="editor" title="Editor" icon="square.and.pencil">
        <SettingsSection title="Reading">
          <SettingsSwitchRow label="Wrap long lines" value={wrap} onValueChange={setWrap} />
        </SettingsSection>
      </SettingsPage>
    </SettingsWindow>
  );
}
```

Add `SettingsSelectRow`, `SettingsSegmentedRow`, or `SettingsImageChoiceRow` for controlled choices. Each image option has a `label`, `value`, and one React Native `image` source. Rows accept an optional `description` and `info` tooltip. Pass a custom control as children of `SettingsRow`, or put a full-width custom element directly in a section.

## WebView, Markdown and HTML

- `/webview` is a Spark-owned subset over `react-native-webview@16.0.0` (WebKit on macOS, not Chromium). Upstream platform-specific props reject; import `react-native-webview` directly if you need its full surface. Nothing native is exposed to pages: define a navigation policy and expose only intended message handlers.
- `/markdown` (`Markdown`, `MarkdownInput`, `EditableMarkdown`) and `/html` need their optional peers `react-native-enriched-markdown@1.2.0` / `react-native-enriched-html@1.1.1`. They have no Windows implementation: universal apps targeting Windows exclude them in `expoByPlatform.windows.autolinking.exclude`.
- `spark doctor` reports a missing optional peer for these imports.

## Styling

Uniwind/Tailwind classes are optional (`/ui/uniwind`, `cn` from `/ui/classnames`). Theme setup is in `docs/styling.md` in the Spark repository; it is not shipped with the package.

## Platforms

`/ui` core controls: macOS, Windows, iOS, Android (no `Checkbox`, `RadioGroup` or disclosure button), web. Specialized `/ui/*` views: macOS and Windows, except `/ui/windows` (Windows). `/webview`: macOS, Windows. `/markdown`, `/html`: macOS (and upstream mobile), not Windows.
