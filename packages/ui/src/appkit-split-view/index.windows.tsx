import type { Availability } from "@legendapp/spark-desktop-app/src/contracts";
import { useWindowsTheme, WindowAppearanceContext, windowsRadius } from "@legendapp/spark-windows-shell";
import { useContext, useState } from "react";
import { StyleSheet, type ViewStyle } from "react-native";

import { useControl } from "../control";
import type { SidebarSplitViewProps, SplitViewTitleBarOverlay } from "./index";
import { type SplitPane, SplitPanes } from "./SplitPanes";
import { present, validateSidebarSplit } from "./validation";

export type * from "./index";
export const getSplitViewAvailability = (): Availability => ({ available: true });

/** The app's own changes win. In between, the user may hide or show the pane. */
function useCollapsed(requested: boolean, onChange?: (collapsed: boolean) => void) {
  const [state, setState] = useState({ collapsed: requested, requested });
  if (state.requested !== requested) setState({ collapsed: requested, requested });
  const change = (collapsed: boolean) => {
    setState({ collapsed, requested });
    onChange?.(collapsed);
  };
  return [state.requested === requested ? state.collapsed : requested, change] as const;
}

/** Mica shows through a tint as far as the app lets glass through. */
function useTint() {
  const { colors, highContrast, transparency } = useWindowsTheme();
  return (tint: SplitViewTitleBarOverlay | undefined) => {
    if (!tint) return undefined;
    if (highContrast) return colors.window;
    const opacity = transparency ? tint.opacity ?? 1 : 1;
    return tint.color.slice(0, 7) + Math.round(opacity * 255).toString(16).padStart(2, "0");
  };
}

/**
 * WinUI's NavigationView layout: the sidebar lies on the window's own background and the content on a raised layer.
 * The title bar is above the split, so `titleBar`, which styles the Mac's bar over the content, has nothing to do.
 */
function Panes({ content, contentGlassTint, contentMinWidth = 320, dividerColor, inspector, inspectorCollapsed = false, inspectorMinWidth = 220, inspectorWidth = inspectorMinWidth, list, listMinWidth = 240, listWidth = listMinWidth, onError, onInspectorCollapsedChange, onResize, onSidebarCollapsedChange, sharedGlassTint, sidebar, sidebarCollapsed = false, sidebarMinWidth = 180, sidebarWidth = sidebarMinWidth, ref, style, ...props }: Omit<SidebarSplitViewProps, "appearance" | "children" | "contentGlassUnderSidebar" | "initialPaneMetrics" | "startupPending" | "titleBar">) {
  const { colors, dark } = useWindowsTheme();
  const tint = useTint();
  const control = useControl({ onError, ref });
  // What the user dragged a pane to, until the app asks for another size.
  const [moved, setMoved] = useState<Readonly<Record<string, { requested: number; size: number }>>>({});
  const [sidebarHidden, setSidebarHidden] = useCollapsed(sidebarCollapsed, onSidebarCollapsedChange);
  const [inspectorHidden, setInspectorHidden] = useCollapsed(inspectorCollapsed, onInspectorCollapsedChange);
  const requested: Record<string, number> = { inspector: inspectorWidth, list: listWidth, sidebar: sidebarWidth };
  const size = (id: string) => (moved[id]?.requested === requested[id] ? moved[id].size : requested[id]);
  const line = dividerColor === undefined ? colors.divider : typeof dividerColor === "string" ? dividerColor : dark ? dividerColor.dark : dividerColor.light;
  const shared = tint(sharedGlassTint);
  const layer: ViewStyle = shared || contentGlassTint
    ? { backgroundColor: tint(contentGlassTint) }
    : { backgroundColor: colors.layer, borderTopLeftRadius: sidebarHidden ? 0 : windowsRadius.overlay };
  const panes: SplitPane[] = [
    { collapsed: sidebarHidden, content: sidebar, id: "sidebar", onCollapsedChange: setSidebarHidden, rule: { min: sidebarMinWidth }, size: size("sidebar") },
    ...(present(list) ? [{ content: list, id: "list", rule: { min: listMinWidth }, size: size("list"), style: layer }] : []),
    { content, id: "content", rule: { flexible: true, min: contentMinWidth }, size: contentMinWidth, style: present(list) ? { backgroundColor: layer.backgroundColor } : layer },
    ...(present(inspector) ? [{ collapsed: inspectorHidden, content: inspector, id: "inspector", onCollapsedChange: setInspectorHidden, rule: { min: inspectorMinWidth }, size: size("inspector"), style: { backgroundColor: layer.backgroundColor } }] : []),
  ];
  return (
    <SplitPanes
      {...props}
      dividerColor={line}
      horizontal
      onMove={(sizes) => setMoved((previous) => ({ ...previous, ...Object.fromEntries(Object.entries(sizes).map(([id, width]) => [id, { requested: requested[id], size: width }])) }))}
      onReset={(id) => setMoved(({ [id]: _reset, ...others }) => others)}
      onSizes={onResize && ((sizes, _width, height) => {
        let x = 0;
        const frames = Object.fromEntries(panes.map(({ collapsed, id }, index) => {
          const frame = { height: collapsed ? 0 : height, width: sizes[index], x };
          x += collapsed ? 0 : sizes[index] + 1;
          return [id, frame];
        }));
        const { content: main, inspector: right = none, list: middle = none, sidebar: left } = frames;
        onResize({
          contentHeight: main.height, contentWidth: main.width, contentX: main.x, contentY: 0, height,
          inspectorHeight: right.height, inspectorWidth: right.width, inspectorX: right.x, inspectorY: 0,
          listHeight: middle.height, listWidth: middle.width, listX: middle.x, listY: 0, phase: "ready",
          sidebarHeight: left.height, sidebarWidth: left.width, sidebarX: 0, sidebarY: 0,
        });
      })}
      panes={panes}
      ref={control.ref}
      style={[styles.split, shared !== undefined && { backgroundColor: shared }, style]}
    />
  );
}
const none = { height: 0, width: 0, x: 0 };

export function SidebarSplitView(props: SidebarSplitViewProps) {
  validateSidebarSplit(props);
  const { appearance = "system", children: _children, contentGlassUnderSidebar: _under, initialPaneMetrics: _metrics, startupPending: _pending, titleBar: _titleBar, ...panes } = props;
  const inherited = useContext(WindowAppearanceContext);
  return <WindowAppearanceContext.Provider value={appearance === "system" ? inherited : appearance}><Panes {...panes} /></WindowAppearanceContext.Provider>;
}

const styles = StyleSheet.create({ split: { flex: 1 } });
