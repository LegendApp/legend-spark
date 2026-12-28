import { SparkError } from "@legendapp/spark-desktop-app/src/contracts";
import { Children, Fragment, isValidElement, type ComponentType, type ReactElement, type ReactNode } from "react";
import { callback, finite, identifier } from "../specialized";
import type { SidebarItemData, SidebarItemProps, SidebarProps, SidebarWindowsOptions } from "./index";
export type SidebarEntry = Omit<SidebarItemData, "children" | "label"> & { label?: string; parentId?: string };
function count(value: unknown) {
  if (value !== undefined && (typeof value !== "number" || !Number.isInteger(value) || value < 0)) throw new SparkError("E_INVALID_ARGUMENT", "Sidebar count must be a non-negative integer");
}
function flag(value: unknown, name: string) {
  if (value !== undefined && typeof value !== "boolean") throw new SparkError("E_INVALID_ARGUMENT", `Expected ${name} boolean`);
}
export function flattenItems(items: readonly SidebarItemData[], parentId: string | undefined, entries: SidebarEntry[]) {
  if (!Array.isArray(items)) throw new SparkError("E_INVALID_ARGUMENT", "Expected sidebar items array");
  for (const item of items) {
    if (!item || typeof item !== "object") throw new SparkError("E_INVALID_ARGUMENT", "Invalid sidebar item");
    const { children, ...entry } = item;
    entries.push({ ...entry, parentId });
    if (item.children !== undefined) flattenItems(item.children, item.id, entries);
  }
  return entries;
}
const disclosures = ["expanded", "collapsed", "none"];
function color(value: unknown, name: string) {
  if (value !== undefined && (typeof value !== "string" || !/^#(?:[\da-f]{6}|[\da-f]{8})$/i.test(value))) throw new SparkError("E_INVALID_ARGUMENT", `Expected #RRGGBB or #RRGGBBAA ${name}`);
}
export function stringList(value: unknown, name: string): readonly string[] {
  if (!Array.isArray(value)) throw new SparkError("E_INVALID_ARGUMENT", `Expected ${name} array`);
  for (const id of value) identifier(id, name);
  return value;
}
export function validateRows(entries: readonly SidebarEntry[], labeled: boolean) {
  const ids = new Set<string>(), selectableIds = new Set<string>();
  for (const item of entries) {
    identifier(item.id, "sidebar ID");
    if (ids.has(item.id)) throw new SparkError("E_INVALID_ARGUMENT", "Sidebar IDs must be unique");
    if (item.parentId !== undefined && !ids.has(item.parentId)) throw new SparkError("E_INVALID_ARGUMENT", "Sidebar parentId must identify an earlier row");
    ids.add(item.id);
    flag(item.selectable, "selectable"); flag(item.group, "group"); count(item.count);
    if (item.group && item.selectable) throw new SparkError("E_INVALID_ARGUMENT", "Sidebar group rows are not selectable");
    if (labeled) identifier(item.label, "sidebar label");
    if (item.symbol !== undefined) identifier(item.symbol, "sidebar symbol");
    if (item.symbolSize !== undefined) finite(item.symbolSize, "sidebar symbol size", 1);
    if (item.indent !== undefined) finite(item.indent, "sidebar indent", -Infinity);
    if (item.disclosure !== undefined && !disclosures.includes(item.disclosure)) throw new SparkError("E_INVALID_ARGUMENT", "Invalid sidebar disclosure");
    color(item.symbolColor, "symbol color"); color(item.color, "label color"); color(item.disclosureColor, "disclosure color");
    if (item.selectable !== false && !item.group) selectableIds.add(item.id);
  }
  return { ids, selectableIds };
}
export function childRows(children: ReactNode, SidebarItem: ComponentType<SidebarItemProps>): ReactElement<SidebarItemProps>[] {
  const rows: ReactElement<SidebarItemProps>[] = [];
  Children.forEach(children, child => {
    if (child === null) return;
    if (isValidElement<{ children?: ReactNode }>(child) && child.type === Fragment) { rows.push(...childRows(child.props.children, SidebarItem)); return; }
    if (!isValidElement<SidebarItemProps>(child) || child.type !== SidebarItem) throw new SparkError("E_INVALID_ARGUMENT", "Sidebar children must be SidebarItem elements or fragments");
    rows.push(child);
  });
  return rows;
}
type SidebarOptions = Pick<SidebarProps, "contentInsetTop" | "contextHighlightEnabled" | "contextMenuTargetId" | "defaultRowHeight" | "items" | "listStyle" | "onContentLayout" | "onContextMenu" | "onDoubleClick" | "onExpandedChange" | "onFileDrop" | "onPressStart" | "onSelectionChange" | "selectedId" | "selectedIds">;
/** Whether several rows can be selected. */
export function validateSidebar({ contentInsetTop, contextHighlightEnabled, contextMenuTargetId, defaultRowHeight, items, listStyle, onContentLayout, onContextMenu, onDoubleClick, onExpandedChange, onFileDrop, onPressStart, onSelectionChange, selectedId, selectedIds }: SidebarOptions) {
  flag(contextHighlightEnabled, "contextHighlightEnabled");
  finite(contentInsetTop, "content inset"); finite(defaultRowHeight, "row height", 1);
  callback(onContentLayout, "content layout"); callback(onContextMenu, "context menu"); callback(onDoubleClick, "double click"); callback(onExpandedChange, "expanded change"); callback(onFileDrop, "file drop"); callback(onPressStart, "press start");
  if (contextMenuTargetId !== undefined && contextMenuTargetId !== null) identifier(contextMenuTargetId, "context menu target ID");
  if (listStyle !== "sidebar" && listStyle !== "plain" && listStyle !== "inset") throw new SparkError("E_INVALID_ARGUMENT", "Invalid sidebar list style");
  if (typeof onSelectionChange !== "function") throw new SparkError("E_INVALID_ARGUMENT", "Sidebar selection is controlled and requires onSelectionChange");
  if (items !== undefined && !Array.isArray(items)) throw new SparkError("E_INVALID_ARGUMENT", "Expected sidebar items array");
  const multiple = selectedIds !== undefined;
  if (multiple === (selectedId !== undefined)) throw new SparkError("E_INVALID_ARGUMENT", "Use either selectedId or selectedIds");
  return multiple;
}
export function selectedRows(selectable: ReadonlySet<string>, selectedId: string | null | undefined, selectedIds: readonly string[] | undefined): readonly string[] {
  const selected = selectedIds !== undefined ? stringList(selectedIds, "selected sidebar ID") : selectedId === null || selectedId === undefined ? [] : [selectedId];
  for (const id of selected) if (!selectable.has(id)) throw new SparkError("E_INVALID_ARGUMENT", "Selected sidebar ID must identify a selectable row");
  if (new Set(selected).size !== selected.length) throw new SparkError("E_INVALID_ARGUMENT", "Selected sidebar IDs must be unique");
  return selected;
}
export function validateItem({ id, parentId, group, count: rowCount, rowHeight, selectable, onContextMenu }: SidebarItemProps) {
  identifier(id, "sidebar ID"); callback(onContextMenu, "context menu");
  if (parentId !== undefined) identifier(parentId, "sidebar parentId");
  flag(group, "group"); count(rowCount);
  if (group && selectable) throw new SparkError("E_INVALID_ARGUMENT", "Sidebar group rows are not selectable");
  if (rowHeight !== undefined && rowHeight !== "auto") finite(rowHeight, "row height", 1);
  if (typeof selectable !== "boolean") throw new SparkError("E_INVALID_ARGUMENT", "Expected selectable boolean");
}
export function validateWindowsOptions(options: SidebarWindowsOptions) {
  if (!options || typeof options !== "object") throw new SparkError("E_INVALID_ARGUMENT", "Invalid sidebar windows options");
  for (const key of Object.keys(options)) if (!["dragSource", "onRowKeyDown", "selectionFollowsFocus"].includes(key)) throw new SparkError("E_UNSUPPORTED_OPTION", `Unknown sidebar windows option: ${key}`);
  callback(options.dragSource, "drag source"); callback(options.onRowKeyDown, "row key"); flag(options.selectionFollowsFocus, "selectionFollowsFocus");
}
