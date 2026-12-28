import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { Text, View, type NativeSyntheticEvent } from "react-native";
import { SparkError } from "@legendapp/spark-desktop-app/src/contracts";
import type { DragPayload } from "@legendapp/spark-drag-drop";
import { useControl } from "../control";
import { finite, identifier, macosViewAvailability, type SpecializedViewProps } from "../specialized";
import NativeSidebar from "./SidebarNativeComponent";
import NativeSidebarItem from "./SidebarItemNativeComponent";
import { childRows, flattenItems, selectedRows, stringList, validateItem, validateRows, validateSidebar } from "./validation";
export interface SidebarItemData {
  id: string;
  label: string;
  selectable?: boolean;
  /** A section header: the source list's group-row style, never selectable. */
  group?: boolean;
  /** A trailing count in the system's secondary style. */
  count?: number;
  /** Nested rows, shown under a disclosure (Show/Hide on group rows). */
  children?: readonly SidebarItemData[];
  /** An SF Symbol before the label, `symbolSize` points (default 14) in `symbolColor`. */
  symbol?: string;
  symbolColor?: string;
  symbolSize?: number;
  /** The label color. Colors are #RRGGBB or #RRGGBBAA. */
  color?: string;
  /** Moves the row's chevron, symbol and label from the leading edge by this many points. */
  indent?: number;
  /** A chevron before the symbol for expansion the app manages itself, as in a flattened tree. Clicking the row reports
   * `onExpandedChange` with the other state. `none` keeps the chevron's space. */
  disclosure?: "expanded" | "collapsed" | "none";
  disclosureColor?: string;
}
export type SidebarRowHeight = number | "auto";
export interface SidebarSelectionEvent { id: string | null; ids: string[] }
export interface SidebarExpandedChangeEvent { id: string; expanded: boolean }
export interface SidebarDoubleClickEvent { id: string }
export interface SidebarPressStartEvent { id: string }
/** `duplicate` is true while ⌘ is held: copy the files instead of moving them. */
export interface SidebarFileDropEvent { id: string; paths: string[]; duplicate: boolean }
export interface SidebarContentLayoutEvent { width: number; height: number }
export interface SidebarContextMenuEvent {
  id: string;
  /** Logical top-left coordinates within the row and the owning window's content. */
  position: { x: number; y: number };
  windowPosition: { x: number; y: number };
  modifiers: { alt: boolean; control: boolean; meta: boolean; shift: boolean };
}
export type SidebarListStyle = "sidebar" | "plain" | "inset";
export interface SidebarBaseProps extends Omit<SpecializedViewProps, "children"> {
  contentInsetTop?: number;
  /** Draws an outline around a right-clicked row. Defaults to true. */
  contextHighlightEnabled?: boolean;
  /** `sidebar` (default) is the source list for window sidebars; `plain` is a content list with standard selection. `inset` has rounded selection over a clear background. */
  listStyle?: SidebarListStyle;
  defaultRowHeight?: number;
  /** IDs of collapsed rows. Applied when the value changes; the user's toggles report through `onExpandedChange`. */
  collapsedIds?: readonly string[];
  onExpandedChange?: (event: SidebarExpandedChangeEvent) => void;
  /** Files dropped on a row, from the Finder or from another row. Rows whose ID is an absolute path can then be dragged
   * out as that file. The app moves or copies the files itself. */
  onFileDrop?: (event: SidebarFileDropEvent) => void;
  onDoubleClick?: (event: SidebarDoubleClickEvent) => void;
  /** The mouse went down on a selectable row, before a release there selects it. Use it to prepare what the row opens;
   * the press can still end without a selection. Not sent for right-clicks, repeated clicks or clicks with modifier keys. */
  onPressStart?: (event: SidebarPressStartEvent) => void;
  onContentLayout?: (event: SidebarContentLayoutEvent) => void;
  onSelectionChange: (event: SidebarSelectionEvent) => void;
  /** A right-click on an `items` row that no SidebarItem draws. */
  onContextMenu?: (event: SidebarContextMenuEvent) => void;
  /** Outlines this row while the app shows a menu for it, such as one it opens after a right-click. */
  contextMenuTargetId?: string | null;
  /** What Windows adds, for trees of files. Other platforms reject this option. */
  windows?: SidebarWindowsOptions;
}
export interface SidebarWindowsOptions {
  /** What a row carries when it is dragged. Rows with an `onFileDrop` take its files as a move, and other apps as they like. */
  dragSource?: (id: string) => DragPayload | undefined;
  /** F2 or Delete was pressed on the row that has the focus. */
  onRowKeyDown?: (event: SidebarRowKeyEvent) => void;
  /** False when the arrow keys only move the focus, and Enter chooses the row. Defaults to true. */
  selectionFollowsFocus?: boolean;
}
export interface SidebarRowKeyEvent { id: string; key: "F2" | "Delete" }
/** `selectedId` selects one row; `selectedIds` enables multiple selection (⌘/⇧-click). */
export type SidebarSelectionProps = { selectedId: string | null; selectedIds?: never } | { selectedIds: readonly string[]; selectedId?: never };
/** With `items`, the native list draws every row and recycles its cells, so long lists cost no React rows. SidebarItem
 * children may still draw the `items` rows with their IDs, such as section headers with their own controls. */
export type SidebarProps = SidebarBaseProps & SidebarSelectionProps & ({ items: readonly SidebarItemData[]; children?: ReactNode } | { items?: never; children: ReactNode });
export interface SidebarItemProps extends SpecializedViewProps {
  id: string;
  /** Nests this row under an earlier row. */
  parentId?: string;
  /** A section header: the source list's group-row style, never selectable. */
  group?: boolean;
  /** A trailing count in the system's secondary style, beside the row's content. */
  count?: number;
  rowHeight?: SidebarRowHeight;
  selectable?: boolean;
  onContextMenu?: (event: SidebarContextMenuEvent) => void;
}
// Inside a Sidebar: the row width the native list reports, which React rows take, since it excludes
// the source-list insets and a scroller. Undefined until the first native layout.
const SidebarContext = createContext<{ rowWidth: number | undefined } | null>(null);
export function getSidebarAvailability() {
  const availability = macosViewAvailability("Sidebar");
  return availability.available ? macosViewAvailability("SidebarItem") : availability;
}
export function Sidebar({ items, children, selectedId, selectedIds, collapsedIds, contentInsetTop = 0, contextHighlightEnabled = true, contextMenuTargetId, defaultRowHeight = 28, listStyle = "sidebar", onContentLayout, onContextMenu, onDoubleClick, onFileDrop, onExpandedChange, onPressStart, onSelectionChange, ref, onError, windows, ...props }: SidebarProps) {
  if (windows !== undefined) throw new SparkError("E_UNSUPPORTED_OPTION", "Sidebar windows options require Windows");
  const multiple = validateSidebar({ contextHighlightEnabled, contentInsetTop, contextMenuTargetId, defaultRowHeight, items, listStyle, onContentLayout, onContextMenu, onDoubleClick, onExpandedChange, onFileDrop, onPressStart, onSelectionChange, selectedId, selectedIds });
  // Item rows change only with `items`, so the rows of a long list are not validated and serialized again on each render.
  const { ids, selectableIds, itemsJson } = useMemo(() => {
    const entries = items === undefined ? undefined : flattenItems(items, undefined, []);
    return { ...validateRows(entries ?? [], true), itemsJson: entries === undefined ? "" : JSON.stringify(entries.map(({ id, label, group, selectable = !group, count, parentId, symbol, symbolColor, symbolSize, color, indent, disclosure, disclosureColor }) =>
      ({ id, title: label, selectable, group, count, parentId, symbol, symbolColor, symbolSize, color, indent, disclosure, disclosureColor }))) };
  }, [items]);
  const childSelectableIds = useMemo(() => {
    const rows = childRows(children, SidebarItem).map(row => row.props);
    if (items === undefined) return validateRows(rows, false).selectableIds;
    for (const row of rows) if (!ids.has(row.id)) throw new SparkError("E_INVALID_ARGUMENT", "A SidebarItem beside items must draw an item row");
  }, [children, ids, items]);
  const selectable = childSelectableIds ?? selectableIds;
  const selected = selectedRows(selectable, selectedId, selectedIds);
  const selectedKey = selected.join("\n");
  const selectedIdsJson = useMemo(() => JSON.stringify(selected), [selectedKey]);
  const collapsedIdsJson = useMemo(() => collapsedIds === undefined ? "" : JSON.stringify(stringList(collapsedIds, "collapsed sidebar ID")), [collapsedIds]);
  const control = useControl({ ref, onError }, getSidebarAvailability());
  const [selectionRevision, revise] = useState(0);
  const [rowWidth, setRowWidth] = useState<number>();
  function selection(event: NativeSyntheticEvent<{ id: string; idsJson: string }>) {
    if (!control.active()) return;
    const id = event?.nativeEvent?.id;
    let ids: unknown;
    try { ids = JSON.parse(event?.nativeEvent?.idsJson); } catch { ids = undefined; }
    if (typeof id !== "string" || !Array.isArray(ids) || (id !== "" && !ids.includes(id)) || ids.some(value => typeof value !== "string" || !selectable.has(value)) || (!multiple && ids.length > 1)) {
      control.error(new SparkError("E_INVALID_DATA", "Invalid sidebar selection")); return;
    }
    revise(value => value + 1); onSelectionChange?.({ id: id || null, ids: ids as string[] });
  }
  function expandedChange(event: NativeSyntheticEvent<{ id: string; expanded: boolean }>) {
    if (!control.active()) return;
    const data = event?.nativeEvent;
    if (typeof data?.id !== "string" || data.id === "" || typeof data.expanded !== "boolean") { control.error(new SparkError("E_INVALID_DATA", "Invalid sidebar expansion")); return; }
    onExpandedChange?.({ id: data.id, expanded: data.expanded });
  }
  function fileDrop(event: NativeSyntheticEvent<{ id: string; pathsJson: string; duplicate: boolean }>) {
    if (!control.active()) return;
    const data = event?.nativeEvent;
    let paths: unknown;
    try { paths = JSON.parse(data?.pathsJson); } catch { paths = undefined; }
    if (typeof data?.id !== "string" || data.id === "" || typeof data.duplicate !== "boolean" || !Array.isArray(paths) || !paths.length || paths.some(path => typeof path !== "string" || !path.startsWith("/"))) {
      control.error(new SparkError("E_INVALID_DATA", "Invalid sidebar file drop")); return;
    }
    onFileDrop?.({ id: data.id, paths: paths as string[], duplicate: data.duplicate });
  }
  function contextMenu(event: NativeSyntheticEvent<{ id: string; x: number; y: number; pageX: number; pageY: number; altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }>) {
    if (!control.active()) return;
    const data = event?.nativeEvent;
    try {
      identifier(data?.id, "sidebar ID");
      for (const key of ["x", "y", "pageX", "pageY"] as const) finite(data[key], key, -Infinity);
      for (const key of ["altKey", "ctrlKey", "metaKey", "shiftKey"] as const) if (typeof data[key] !== "boolean") throw new Error("Invalid modifiers");
    } catch (cause) { control.error(new SparkError("E_INVALID_DATA", "Invalid sidebar context menu event", { cause })); return; }
    onContextMenu?.({ id: data.id, position: { x: data.x, y: data.y }, windowPosition: { x: data.pageX, y: data.pageY }, modifiers: { alt: data.altKey, control: data.ctrlKey, meta: data.metaKey, shift: data.shiftKey } });
  }
  function doubleClick(event: NativeSyntheticEvent<{ id: string }>) {
    if (!control.active()) return;
    const id = event?.nativeEvent?.id;
    if (typeof id !== "string" || id === "") { control.error(new SparkError("E_INVALID_DATA", "Invalid sidebar double click")); return; }
    onDoubleClick?.({ id });
  }
  function pressStart(event: NativeSyntheticEvent<{ id: string }>) {
    if (!control.active()) return;
    const id = event?.nativeEvent?.id;
    // The row can be replaced while its event is on the way.
    if (selectable.has(id)) onPressStart?.({ id });
  }
  function layout(event: NativeSyntheticEvent<{ width: number; height: number }>) {
    if (!control.active()) return;
    try { finite(event?.nativeEvent?.width, "content width"); finite(event?.nativeEvent?.height, "content height"); }
    catch (cause) { control.error(new SparkError("E_INVALID_DATA", "Invalid sidebar layout", { cause })); return; }
    onContentLayout?.({ width: event.nativeEvent.width, height: event.nativeEvent.height });
  }
  function rowLayout(event: NativeSyntheticEvent<{ width: number }>) {
    if (!control.active()) return;
    try { finite(event?.nativeEvent?.width, "row width"); }
    catch (cause) { control.error(new SparkError("E_INVALID_DATA", "Invalid sidebar row layout", { cause })); return; }
    setRowWidth(event.nativeEvent.width);
  }
  const context = useMemo(() => ({ rowWidth }), [rowWidth]);
  if (control.failed) return <View {...props} ref={control.ref}><SidebarContext.Provider value={context}>{items ? flattenItems(items, undefined, []).map(item => <Text key={item.id}>{item.label}</Text>) : children}</SidebarContext.Provider></View>;
  return <NativeSidebar {...props} ref={control.ref} itemsJson={itemsJson} listStyle={listStyle} contextHighlightEnabled={contextHighlightEnabled} allowsMultipleSelection={multiple} selectedIdsJson={selectedIdsJson} selectionRevision={selectionRevision} collapsedIdsJson={collapsedIdsJson} contentInsetTop={contentInsetTop} defaultRowHeight={defaultRowHeight} onSidebarLayout={layout} onSidebarRowLayout={rowLayout} onSidebarSelectionChange={selection} onSidebarExpandedChange={expandedChange} onSidebarDoubleClick={doubleClick} contextMenuTargetId={contextMenuTargetId ?? ""} onSidebarContextMenu={contextMenu} fileDropEnabled={!!onFileDrop} onSidebarFileDrop={fileDrop} onSidebarPressStart={pressStart}>
    <SidebarContext.Provider value={context}>{children}</SidebarContext.Provider>
  </NativeSidebar>;
}
export function SidebarItem({ id, children, parentId, group = false, count: rowCount, rowHeight, selectable = !group, onContextMenu, ref, onError, style, ...props }: SidebarItemProps) {
  const sidebar = useContext(SidebarContext);
  if (!sidebar) throw new SparkError("E_INVALID_ARGUMENT", "SidebarItem requires a Sidebar parent");
  validateItem({ id, parentId, group, count: rowCount, rowHeight, selectable, onContextMenu });
  const [ownWidth, setOwnWidth] = useState<number>();
  const control = useControl({ ref, onError }, getSidebarAvailability());
  function contextMenu(event: NativeSyntheticEvent<{ x: number; y: number; pageX: number; pageY: number; altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }>) {
    if (!control.active()) return;
    const data = event?.nativeEvent;
    try {
      for (const key of ["x", "y", "pageX", "pageY"] as const) finite(data?.[key], key, -Infinity);
      for (const key of ["altKey", "ctrlKey", "metaKey", "shiftKey"] as const) if (typeof data[key] !== "boolean") throw new Error("Invalid modifiers");
    } catch (cause) { control.error(new SparkError("E_INVALID_DATA", "Invalid sidebar context menu event", { cause })); return; }
    onContextMenu?.({ id, position: { x: data.x, y: data.y }, windowPosition: { x: data.pageX, y: data.pageY }, modifiers: { alt: data.altKey, control: data.ctrlKey, meta: data.metaKey, shift: data.shiftKey } });
  }
  function itemLayout(event: NativeSyntheticEvent<{ width: number }>) {
    if (!control.active()) return;
    try { finite(event?.nativeEvent?.width, "row width"); }
    catch (cause) { control.error(new SparkError("E_INVALID_DATA", "Invalid sidebar row layout", { cause })); return; }
    setOwnWidth(event.nativeEvent.width);
  }
  if (control.failed) return <View {...props} style={style} ref={control.ref}>{children}</View>;
  const width = ownWidth ?? sidebar.rowWidth;
  return <NativeSidebarItem {...props} style={width === undefined ? style : [style, { width }]} ref={control.ref} itemId={id} parentId={parentId ?? ""} group={group} count={rowCount ?? -1} autoHeight={rowHeight === "auto"} rowHeight={typeof rowHeight === "number" ? rowHeight : 0} selectable={selectable} onRightClick={contextMenu} onSidebarItemLayout={itemLayout}>{children}</NativeSidebarItem>;
}
