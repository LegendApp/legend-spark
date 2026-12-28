import type { MenuAction } from "@legendapp/spark-desktop-app/src/contracts/menu";
export type { MenuAction } from "@legendapp/spark-desktop-app/src/contracts/menu";
export type WindowId = string;
export type DisplayId = string;
export interface Size { width: number; height: number }
/** Pointer position in logical units relative to the containing display's top-left corner. */
export interface CursorPoint { displayId: DisplayId; x: number; y: number }
/** Outer frame in logical units from the identified display's top-left corner. */
export interface WindowBounds extends Size { displayId: DisplayId; x: number; y: number }
export interface DisplayInfo {
  id: DisplayId;
  persistentId: string | null;
  name: string;
  primary: boolean;
  size: Size;
  workArea: { x: number; y: number; width: number; height: number };
  scaleFactor: number;
}
export type WindowKind =
  | { kind?: "window"; parentId?: WindowId; modal?: false }
  | { kind: "window"; parentId: WindowId; modal: true }
  | { kind: "overlay"; parentId?: WindowId; modal?: never };
export interface WindowAppearanceOptions {
  title?: string;
  appearance?: "system" | "light" | "dark";
  titleBarStyle?: "default" | "overlay" | "hidden" | "borderless";
  backgroundColor?: string;
  transparent?: boolean;
  hasShadow?: boolean;
  alwaysOnTop?: boolean;
  resizable?: boolean;
  closable?: boolean;
  minimizable?: boolean;
  /** Null clears this constraint back to the supported 100–20000 logical-unit range. */
  minSize?: Size | null;
  maxSize?: Size | null;
}
export type WindowOpenOptions = WindowKind & WindowAppearanceOptions & {
  id: WindowId;
  component: string;
  props?: Record<string, unknown>;
  size?: Size;
  position?: { displayId: DisplayId; x: number; y: number };
  show?: boolean;
  /** macOS: show the window directly behind this window without focusing it, or in front without focusing it while that window is not visible. */
  showBehind?: WindowId;
  restoreBounds?: boolean;
  macos?: MacOSWindowOptions;
};
export interface WindowUpdateOptions extends WindowAppearanceOptions { macos?: MacOSWindowUpdateOptions }
export interface WindowInfo {
  id: WindowId;
  kind: "window" | "overlay";
  title: string;
  parentId: WindowId | null;
  modal: boolean;
  visible: boolean;
  focused: boolean;
  minimized: boolean;
  maximized: boolean;
  fullscreen: boolean;
  bounds: WindowBounds;
}
export type CloseResult = { closed: true } | { closed: false; reason: "vetoed" };
export interface ShowWindowOptions {
  /** Makes the window key within the app (default true). Does not bring an inactive app in front of other apps. */
  focus?: boolean;
  /**
   * Activates the app first so the window comes in front of other apps (default false). Use it when showing a window
   * in response to a tray, popover, menu bar or dock-menu click, since non-activating panels don't activate the app.
   */
  activate?: boolean;
}
export interface CenterWindowOptions { displayId?: DisplayId }
export interface WindowEventMap {
  focusChanged: { windowId: WindowId; focused: boolean };
  boundsChanged: { windowId: WindowId; bounds: WindowBounds };
  visibilityChanged: { windowId: WindowId; visible: boolean };
  fullscreenChanged: { windowId: WindowId; fullscreen: boolean };
  closed: { windowId: WindowId };
}
export interface MacOSTitleBarControl {
  id: string;
  label?: string;
  placement?: "left" | "right";
  disabled?: boolean;
  selected?: boolean;
  symbol?: string;
  tooltip?: string;
}
export interface MacOSTitleBarOptions {
  contentLayout?: "contentLayoutGuide" | "fullSize";
  transparent?: boolean;
  titleVisibility?: "visible" | "hidden";
  separator?: "automatic" | "none" | "line" | "shadow";
  material?: "none" | "glass" | "titlebar" | "headerView" | "hudWindow" | "sidebar" | "windowBackground";
  /** Needs `material` (not `none` or `glass`) or `tintColor` in the same call. */
  blendingMode?: "behindWindow" | "withinWindow";
  /** Needs `material` (not `none` or `glass`) or `tintColor` in the same call. */
  materialState?: "active" | "inactive" | "followsWindowActiveState";
  /** #RRGGBB or #RRGGBBAA over the material; use alpha to keep the blur visible. Without `material` in the same call, uses `titlebar`. */
  tintColor?: string | { light: string; dark: string };
  trafficLights?: boolean;
  controls?: readonly MacOSTitleBarControl[];
}
export interface MacOSToolbarSegment { value: string; label: string; symbol?: string }
interface ToolbarEntry { id: string; label?: string; placement?: "leading" | "trailing" }
type ToolbarMenuEntry = { id: string; label: string; disabled?: boolean; hidden?: boolean; icon?: { type: "symbol"; name: string } };
type ToolbarMenuItem =
  | { type: "separator" }
  | (ToolbarMenuEntry & { type: "action" })
  | (ToolbarMenuEntry & { type: "checkbox"; checked: boolean })
  | (ToolbarMenuEntry & { type: "slider"; min: number; max: number; value: number; suffix?: string });
type ToolbarPopupMenuItem = Extract<ToolbarMenuItem, { type: "separator" | "action" }>;
export type MacOSToolbarItem =
  | (ToolbarEntry & { type: "button"; disabled?: boolean; bordered?: boolean; symbol?: string; tooltip?: string })
  | (ToolbarEntry & { type: "menu"; disabled?: boolean; bordered?: boolean; symbol?: string; tooltip?: string; width?: number; items: readonly ToolbarMenuItem[] })
  | (ToolbarEntry & { type: "label"; text: string; width?: number })
  | (ToolbarEntry & { type: "search"; disabled?: boolean; collapses?: boolean; placeholder?: string; value?: string; width?: number })
  | (ToolbarEntry & { type: "segmented"; segments: readonly MacOSToolbarSegment[]; value: string | null })
  /** An NSPopUpButton showing the current `value` (null shows nothing selected); choosing an option emits `toolbarSelectionChanged`. `items` (actions and separators) follow the options after a separator and emit `toolbarMenuAction`, leaving the value shown. */
  | (ToolbarEntry & { type: "popup"; options: readonly MacOSToolbarSegment[]; value: string | null; items?: readonly ToolbarPopupMenuItem[]; disabled?: boolean; tooltip?: string; width?: number })
  /** An NSProgressIndicator: `value` from 0 to 1 is determinate; omitted or null is indeterminate (animating). `bar` (default) or `spinner`. Value changes update the item in place. */
  | (ToolbarEntry & { type: "progress"; value?: number | null; variant?: "bar" | "spinner"; width?: number });
export interface MacOSToolbarOptions {
  visible?: boolean;
  style?: "automatic" | "expanded" | "preference" | "unified" | "unifiedCompact";
  items?: readonly MacOSToolbarItem[];
}
export interface MacOSStartupSplitViewOptions {
  sidebarWidth: number;
  sidebarMinWidth: number;
  contentMinWidth: number;
  sidebarCollapsed?: boolean;
  appearance: "light" | "dark";
  backgroundColor: string;
  sidebarBackgroundColor: string;
  contentTitlebarHeight?: number;
  /** Keeps the startup shell until the window's `SidebarSplitView` clears `startupPending`, instead of until React first mounts. */
  waitsForReady?: boolean;
}
export interface MacOSWindowTabbingOptions {
  /** `automatic` (default) follows the user's "Prefer tabs" setting; `preferred` always tabs; `disallowed` never does. */
  mode?: "automatic" | "preferred" | "disallowed";
  /** Windows with the same identifier can share a tab group. Defaults to AppKit's identifier for the window's class. */
  identifier?: string;
}
export interface MacOSWindowOptions {
  panelStyle?: "utility" | "documentModal" | "nonactivating";
  representedUri?: string | null;
  /** NSWindow subtitle, shown under the title (beside it in a compact toolbar). An empty string removes it. */
  subtitle?: string;
  /** Native window tabs (NSWindow tabbing). Windows sharing an `identifier` can merge into one tab group; `preferred` opens them as tabs. */
  tabbing?: MacOSWindowTabbingOptions;
  level?: "normal" | "floating" | "modalPanel" | "mainMenu" | "status" | "screenSaver";
  titleBar?: MacOSTitleBarOptions;
  toolbar?: MacOSToolbarOptions;
  /** Optional pre-React shell. Without the native split-view backend, startup uses the ordinary window content. */
  startupSplitView?: MacOSStartupSplitViewOptions | null;
  /** Reopen a secondary window with its saved frame. Supply both position and size to override that frame. */
  restoreOnLaunch?: boolean;
}
/** Panel class and startup shell are fixed when the native window is created. */
export type MacOSWindowUpdateOptions = Omit<MacOSWindowOptions, "panelStyle">;
export type MacOSWindowEvent =
  | { type: "titleBarAction"; windowId: string; controlId: string }
  | { type: "toolbarAction"; windowId: string; itemId: string }
  | { type: "toolbarSelectionChanged"; windowId: string; itemId: string; value: string }
  | { type: "toolbarSearchChanged" | "toolbarSearchSubmitted"; windowId: string; itemId: string; value: string; shiftKey: boolean }
  | { type: "toolbarMenuAction"; windowId: string; itemId: string; action: MenuAction };
export interface MacOSWindowBoundsOptions { durationMs?: number }
export interface SetWindowBoundsOptions { macos?: MacOSWindowBoundsOptions }
export interface MacOSWindowBlurOptions { radius: number; durationMs?: number }
