import type { MenuAction } from "./menu";
/** What a window's title bar and toolbar are made of, on macOS and Windows. */
export interface TitleBarControl {
  id: string;
  label?: string;
  placement?: "left" | "right";
  disabled?: boolean;
  selected?: boolean;
  symbol?: string;
  tooltip?: string;
}
export interface ToolbarSegment { value: string; label: string; symbol?: string }
interface ToolbarEntry { id: string; label?: string; placement?: "leading" | "trailing" }
type ToolbarMenuEntry = { id: string; label: string; disabled?: boolean; hidden?: boolean; icon?: { type: "symbol"; name: string } };
export type ToolbarMenuItem =
  | { type: "separator" }
  | (ToolbarMenuEntry & { type: "action" })
  | (ToolbarMenuEntry & { type: "checkbox"; checked: boolean })
  | (ToolbarMenuEntry & { type: "slider"; min: number; max: number; value: number; suffix?: string });
type ToolbarPopupMenuItem = Extract<ToolbarMenuItem, { type: "separator" | "action" }>;
export type ToolbarItem =
  | (ToolbarEntry & { type: "button"; disabled?: boolean; bordered?: boolean; symbol?: string; tooltip?: string })
  | (ToolbarEntry & { type: "menu"; disabled?: boolean; bordered?: boolean; symbol?: string; tooltip?: string; width?: number; items: readonly ToolbarMenuItem[] })
  | (ToolbarEntry & { type: "label"; text: string; width?: number })
  | (ToolbarEntry & { type: "search"; disabled?: boolean; collapses?: boolean; placeholder?: string; value?: string; width?: number })
  | (ToolbarEntry & { type: "segmented"; segments: readonly ToolbarSegment[]; value: string | null })
  /** An NSPopUpButton showing the current `value` (null shows nothing selected); choosing an option emits `toolbarSelectionChanged`. `items` (actions and separators) follow the options after a separator and emit `toolbarMenuAction`, leaving the value shown. */
  | (ToolbarEntry & { type: "popup"; options: readonly ToolbarSegment[]; value: string | null; items?: readonly ToolbarPopupMenuItem[]; disabled?: boolean; tooltip?: string; width?: number })
  /** An NSProgressIndicator: `value` from 0 to 1 is determinate; omitted or null is indeterminate (animating). `bar` (default) or `spinner`. Value changes update the item in place. */
  | (ToolbarEntry & { type: "progress"; value?: number | null; variant?: "bar" | "spinner"; width?: number });
export type WindowChromeEvent =
  | { type: "titleBarAction"; windowId: string; controlId: string }
  | { type: "toolbarAction"; windowId: string; itemId: string }
  | { type: "toolbarSelectionChanged"; windowId: string; itemId: string; value: string }
  | { type: "toolbarSearchChanged" | "toolbarSearchSubmitted"; windowId: string; itemId: string; value: string; shiftKey: boolean }
  | { type: "toolbarMenuAction"; windowId: string; itemId: string; action: MenuAction };
/** Spark's own title bar on Windows: the app's menus, the title and a toolbar beside the system's caption buttons. */
export interface WindowsWindowOptions {
  titleBar?: {
    titleVisibility?: "visible" | "hidden";
    /** Beside the title. An empty string removes it. */
    subtitle?: string;
    controls?: readonly TitleBarControl[];
  };
  toolbar?: { visible?: boolean; items?: readonly ToolbarItem[] };
  /** Whether the title bar has the app's menus (default true). Their shortcuts work either way. */
  menuBar?: boolean;
  /** Behind everything the app draws. `mica` is the default, unless the window has a `backgroundColor`. */
  backdrop?: "none" | "mica";
}
