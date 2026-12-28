import { SparkError } from "@legendapp/spark-desktop-app/src/contracts";
import type { ReactNode } from "react";
import { appearance, callback, finite, identifier } from "../specialized";
import type { SidebarSplitViewPaneMetrics, SidebarSplitViewProps, SplitViewTitleBarOverlay } from "./index";
import type { SplitViewPane, SplitViewProps } from "./SplitView";
export function metrics(value: SidebarSplitViewPaneMetrics) {
  if (!value || typeof value !== "object") throw new SparkError("E_INVALID_ARGUMENT", "Expected pane metrics");
  for (const key of ["contentHeight", "contentWidth", "sidebarHeight", "sidebarWidth"] as const) finite(value[key], key);
  for (const key of ["listHeight", "listWidth", "inspectorHeight", "inspectorWidth"] as const) if (value[key] !== undefined) finite(value[key], key);
}
function keys(value: unknown, allowed: readonly string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new SparkError("E_INVALID_ARGUMENT", "Expected title-bar options");
  for (const key of Object.keys(value)) if (!allowed.includes(key)) throw new SparkError("E_UNSUPPORTED_OPTION", `Unknown title-bar option: ${key}`);
}
const hex = (value: unknown) => typeof value === "string" && /^#(?:[\da-f]{6}|[\da-f]{8})$/i.test(value);
export function dividerColors(value: SidebarSplitViewProps["dividerColor"]) {
  if (value === undefined || hex(value)) return [value as string | undefined, undefined];
  if (value && typeof value === "object" && hex(value.light) && hex(value.dark) && Object.keys(value).length === 2) return [value.light, value.dark];
  throw new SparkError("E_INVALID_ARGUMENT", "Expected a #RRGGBB or #RRGGBBAA divider color, or { light, dark }");
}
function overlay(value?: SplitViewTitleBarOverlay) {
  if (value === undefined) return;
  keys(value, ["color", "opacity"]);
  if (!hex(value.color)) throw new SparkError("E_INVALID_ARGUMENT", "Expected #RRGGBB or #RRGGBBAA title-bar color");
  if (value.opacity !== undefined) finite(value.opacity, "overlay opacity", 0, 1);
}
export const present = (pane: ReactNode) => pane !== undefined && pane !== null && typeof pane !== "boolean" && pane !== "";
export function validateSidebarSplit({ appearance: theme = "system", contentGlassTint, sharedGlassTint, children, contentMinWidth = 320, sidebarMinWidth = 180, sidebarWidth, listMinWidth = 240, listWidth, inspectorMinWidth = 220, inspectorWidth, inspectorCollapsed = false, sidebarCollapsed = false, initialPaneMetrics, titleBar = {}, dividerColor, onResize, onSidebarCollapsedChange, onInspectorCollapsedChange }: SidebarSplitViewProps) {
  appearance(theme); finite(contentMinWidth, "minimum content width"); finite(sidebarMinWidth, "minimum sidebar width"); finite(listMinWidth, "minimum list width");
  if (sidebarWidth !== undefined) finite(sidebarWidth, "sidebar width", sidebarMinWidth);
  if (listWidth !== undefined) finite(listWidth, "list width", listMinWidth);
  finite(inspectorMinWidth, "minimum inspector width");
  if (inspectorWidth !== undefined) finite(inspectorWidth, "inspector width", inspectorMinWidth);
  if (typeof inspectorCollapsed !== "boolean") throw new SparkError("E_INVALID_ARGUMENT", "inspectorCollapsed must be a boolean");
  if (typeof sidebarCollapsed !== "boolean" || children !== undefined) throw new SparkError("E_INVALID_ARGUMENT", "Use named sidebar/content panes and a boolean collapsed state");
  if (initialPaneMetrics !== undefined) metrics(initialPaneMetrics);
  keys(titleBar, ["content", "sidebar"]);
  if (titleBar.content !== undefined) { keys(titleBar.content, ["height", "material", "overlay"]); if (titleBar.content.height !== undefined) finite(titleBar.content.height, "title-bar height"); }
  if (titleBar.sidebar !== undefined) keys(titleBar.sidebar, ["overlay"]);
  overlay(contentGlassTint);
  overlay(sharedGlassTint);
  overlay(titleBar.content?.overlay); overlay(titleBar.sidebar?.overlay);
  dividerColors(dividerColor);
  const material = titleBar.content?.material ?? "none";
  if (!["none", "glass", "titlebar", "headerView", "hudWindow", "sidebar", "windowBackground"].includes(material)) throw new SparkError("E_INVALID_ARGUMENT", "Invalid title-bar material");
  callback(onResize, "resize"); callback(onSidebarCollapsedChange, "sidebar collapsed change"); callback(onInspectorCollapsedChange, "inspector collapsed change");
}
export function validateSplit({ children, orientation = "horizontal", dividerStyle = "thin", onResize }: SplitViewProps) {
  if (children !== undefined) throw new SparkError("E_INVALID_ARGUMENT", "Pass split-view content through panes");
  if (orientation !== "horizontal" && orientation !== "vertical") throw new SparkError("E_INVALID_ARGUMENT", "Invalid split-view orientation");
  if (!["thin", "thick", "paneSplitter"].includes(dividerStyle)) throw new SparkError("E_INVALID_ARGUMENT", "Invalid split-view divider style");
  callback(onResize, "resize");
}
export function paneSizing(panes: readonly SplitViewPane[]) {
  if (!Array.isArray(panes)) throw new SparkError("E_INVALID_ARGUMENT", "Expected split-view panes");
  const ids = new Set<string>();
  return Array.from(panes as readonly SplitViewPane[], pane => {
    if (!pane || typeof pane !== "object") throw new SparkError("E_INVALID_ARGUMENT", "Invalid split-view pane");
    const { id, minSize = 0, maxSize, initialSize } = pane;
    identifier(id, "split-view pane ID");
    if (ids.has(id)) throw new SparkError("E_INVALID_ARGUMENT", `Duplicate split-view pane ID: ${id}`);
    ids.add(id);
    finite(minSize, "minimum pane size");
    if (maxSize !== undefined) finite(maxSize, "maximum pane size", minSize);
    if (initialSize !== undefined) finite(initialSize, "initial pane size", minSize, maxSize);
    return { id, minSize, maxSize: maxSize ?? -1, initialSize: initialSize ?? -1 };
  });
}
