import { SparkError, type Availability } from "@legendapp/spark-desktop-app/src/contracts";
import { DragDropView } from "@legendapp/spark-drag-drop";
import { getPressedModifiers, Icon, Press, rowName, useRefValue, useWindowsTheme, windowsRadius, windowsType } from "@legendapp/spark-windows-shell";
import { type ReactElement, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { type GestureResponderEvent, type NativeSyntheticEvent, StyleSheet, Text, View } from "react-native";

import { useControl } from "../control";
import { listAvailability, optionalList } from "../windows/list";
import { rowForText, type TreeEntry, type VisibleRow, visibleRows } from "../windows/rows";
import { type RowKey, useRows } from "../windows/useRows";
import type { SidebarContentLayoutEvent, SidebarItemData, SidebarItemProps, SidebarProps, SidebarRowHeight, SidebarRowKeyEvent } from "./index";
import { childRows, flattenItems, selectedRows, type SidebarEntry, stringList, validateItem, validateRows, validateSidebar, validateWindowsOptions } from "./validation";

export type * from "./index";
export const getSidebarAvailability: () => Availability = listAvailability;

interface Entry extends TreeEntry, Omit<SidebarEntry, "id" | "selectable"> {
  element?: ReactElement<SidebarItemProps>;
  rowHeight?: SidebarRowHeight;
}
type Row = VisibleRow<Entry>;

const idOf = ({ id }: { id: string }) => id;

/** Describes one row to the Sidebar around it, which draws the selection, the disclosure and the count. */
export function SidebarItem({ children, count, group = false, id, onContextMenu, onError, parentId, ref, rowHeight, selectable = !group, style, ...props }: SidebarItemProps) {
  validateItem({ count, group, id, onContextMenu, parentId, rowHeight, selectable });
  const control = useControl({ onError, ref });
  return <View {...props} ref={control.ref} style={style}>{children}</View>;
}

function entriesOf(items: readonly SidebarItemData[] | undefined, children: ReactNode): Entry[] {
  const elements = childRows(children, SidebarItem);
  if (items === undefined) {
    const entries = elements.map((element): Entry => {
      const { count, group = false, id, parentId, rowHeight, selectable = !group } = element.props;
      return { count, element, group, id, parentId, rowHeight, selectable };
    });
    validateRows(entries, false);
    return entries;
  }
  const flat = flattenItems(items, undefined, []);
  const { ids } = validateRows(flat, true);
  const drawn = new Map(elements.map((element) => [element.props.id, element]));
  for (const id of drawn.keys()) if (!ids.has(id)) throw new SparkError("E_INVALID_ARGUMENT", "A SidebarItem beside items must draw an item row");
  return flat.map((item) => ({ ...item, element: drawn.get(item.id), rowHeight: drawn.get(item.id)?.props.rowHeight, selectable: item.selectable ?? !item.group }));
}

const minimumRowHeight = 32;
const indentStep = 16;
const typingTime = 1000;
const absolutePath = /^(?:[a-z]:[\\/]|\\\\)/i;
/** How far Spark lets the pointer go before a press is a drag. */
const dragDistance = 6;
const commandKeys: readonly string[] = ["F2", "Delete"] satisfies SidebarRowKeyEvent["key"][];

const collapsedSet = (ids: readonly string[] | undefined) => new Set(ids && stringList(ids, "collapsed sidebar ID"));
const heightOf = ({ rowHeight }: Entry, fallback: number) => (rowHeight === "auto" ? undefined : Math.max(rowHeight ?? fallback, minimumRowHeight));

export function Sidebar(props: SidebarProps) {
  const { children, collapsedIds, contentInsetTop = 0, contextHighlightEnabled = true, contextMenuTargetId, defaultRowHeight = 28, items, listStyle = "sidebar", onContentLayout, onContextMenu, onDoubleClick, onError, onExpandedChange, onFileDrop, onPressStart, onSelectionChange, ref, selectedId, selectedIds, style, windows = {}, ...rest } = props;
  const multiple = validateSidebar({ contentInsetTop, contextHighlightEnabled, contextMenuTargetId, defaultRowHeight, items, listStyle, onContentLayout, onContextMenu, onDoubleClick, onExpandedChange, onFileDrop, onPressStart, onSelectionChange, selectedId, selectedIds });
  validateWindowsOptions(windows);
  const { dragSource, onRowKeyDown, selectionFollowsFocus } = windows;
  const control = useControl({ onError, ref }, listAvailability());
  const { colors, highContrast } = useWindowsTheme();
  const entries = useMemo(() => entriesOf(items, children), [children, items]);
  // The user opens and closes rows until the app says otherwise.
  const requested = JSON.stringify(collapsedIds ?? []);
  const [closed, setClosed] = useState({ ids: collapsedSet(collapsedIds), requested });
  if (closed.requested !== requested) setClosed({ ids: collapsedSet(collapsedIds), requested });
  const rows = useMemo(() => visibleRows(entries, closed.ids), [closed.ids, entries]);

  const selectable = useMemo(() => new Set(entries.filter((entry) => entry.selectable).map(idOf)), [entries]);
  const selected = selectedRows(selectable, selectedId, selectedIds);
  const { alwaysRender, currentId, currentIndex, goTo, handleKey, listRef, press: pressRow, pressedLast, rowProps } = useRows({ follow: selectionFollowsFocus, multiple, onDoubleClick, onSelectionChange, rows, selected });
  const typed = useRef({ text: "", time: 0 });
  const [dragging, setDragging] = useState(false);
  const [dropId, setDropId] = useState<string>();
  const pressedAt = useRef({ x: 0, y: 0 });

  const expand = (row: Row, expanded: boolean) => {
    if (row.disclosure === undefined) {
      const ids = new Set(closed.ids);
      if (expanded) ids.delete(row.id); else ids.add(row.id);
      setClosed({ ids, requested });
    }
    onExpandedChange?.({ expanded, id: row.id });
  };
  const isOpen = (row: Row) => (row.disclosure === undefined ? row.parent && row.expanded : row.disclosure === "expanded");
  const canOpen = (row: Row) => (row.disclosure === undefined ? row.parent : row.disclosure !== "none");
  const tree = rows.some(row => !row.group && canOpen(row));
  const openMenu = (row: Row, position: { x: number; y: number }, windowPosition: { x: number; y: number }) => {
    const handler = row.element ? row.element.props.onContextMenu : onContextMenu;
    handler?.({ id: row.id, modifiers: getPressedModifiers(), position, windowPosition });
  };
  const press = (row: Row) => {
    if (row.disclosure !== undefined && row.disclosure !== "none") expand(row, row.disclosure === "collapsed");
    else if (row.group && row.parent) expand(row, !row.expanded);
    if (row.selectable) pressRow(row.id);
  };
  const keyDown = (event: NativeSyntheticEvent<RowKey>) => {
    const { altKey = false, ctrlKey = false, key, shiftKey = false } = event.nativeEvent;
    const row = rows[currentIndex];
    if (altKey || handleKey(event.nativeEvent)) return;
    if (commandKeys.includes(key)) {
      if (row && !ctrlKey && !shiftKey) onRowKeyDown?.({ id: row.id, key: key as SidebarRowKeyEvent["key"] });
    } else if (key === "ArrowRight" && row) {
      if (canOpen(row) && !isOpen(row)) expand(row, true);
      else if (row.parent) { const child = rows.slice(currentIndex + 1).find(({ parentId, selectable }) => parentId === row.id && selectable); if (child) goTo(child.id); }
    } else if (key === "ArrowLeft" && row) {
      if (canOpen(row) && isOpen(row)) expand(row, false);
      else { const parent = rows.find(({ id, selectable }) => id === row.parentId && selectable); if (parent) goTo(parent.id); }
    } else if (key.length === 1 && key !== " " && !ctrlKey) {
      const now = Date.now();
      typed.current = { text: now - typed.current.time < typingTime ? typed.current.text + key : key, time: now };
      const found = rowForText(rows, currentId, typed.current.text);
      if (found !== undefined) goTo(found);
    }
  };

  const renderRow = ({ item: row }: { item: Row }) => {
    const isSelected = selected.includes(row.id);
    const height = heightOf(row, defaultRowHeight);
    const open = isOpen(row);
    const pressable = row.selectable || canOpen(row);
    const chevron = canOpen(row) ? <Icon color={row.disclosureColor ?? colors.textSecondary} name={open ? 0xe70d : 0xe76c} size={10} /> : null;
    // WinUI puts a section's chevron at the end, and a tree's before the row.
    const leading = !row.group && (chevron || row.disclosure === "none" || rows.some(({ depth, group, id, parent }) => parent && !group && (depth === row.depth || id === row.parentId)));
    const text = row.color ?? (row.group ? colors.textSecondary : colors.text);
    return (
      <Press
        {...rowProps(row.id)}
        accessibilityLabel={row.element?.props.accessibilityLabel ?? row.label ?? (row.element && rowName(row.element.props.children))}
        accessibilityRole={row.group ? "header" : "menuitem"}
        // Narrator then says how deep a row is and whether it is open. A plain list has nothing to open.
        {...(tree && !row.group && { role: "treeitem" })}
        accessibilityState={{ expanded: canOpen(row) ? open : undefined, selected: isSelected }}
        disabled={!pressable && !(row.element ? row.element.props.onContextMenu : onContextMenu)}
        onContextMenu={({ nativeEvent }: GestureResponderEvent) => openMenu(row, { x: nativeEvent.locationX, y: nativeEvent.locationY }, { x: nativeEvent.pageX, y: nativeEvent.pageY })}
        onPress={({ nativeEvent: { pageX, pageY } }) => {
          // The start of a drag ends the press, which is then no click on the row.
          if ((!dragSource && !onFileDrop) || Math.hypot(pageX - pressedAt.current.x, pageY - pressedAt.current.y) < dragDistance) press(row);
        }}
        onPressIn={({ nativeEvent: { pageX, pageY } }) => {
          pressedAt.current = { x: pageX, y: pageY };
          if (!row.selectable || !onPressStart || pressedLast(row.id)) return;
          const { alt, control, meta, shift } = getPressedModifiers();
          if (!alt && !control && !meta && !shift) onPressStart({ id: row.id });
        }}
        style={({ hovered, pressed }) => [
          styles.row, height === undefined ? styles.auto : { height },
          listStyle === "plain" ? styles.plain : styles.inset,
          { paddingLeft: 12 + row.depth * indentStep + (row.indent ?? 0) },
          row.selectable && { backgroundColor: isSelected ? (hovered && !pressed ? colors.subtlePressed : colors.subtleSelected) : pressed ? colors.subtlePressed : hovered ? colors.subtleHover : "transparent" },
          highContrast && (isSelected || hovered) && { borderColor: colors.accent, borderWidth: 1 },
          (contextMenuTargetId === row.id || dropId === row.id) && { borderColor: colors.accent, borderWidth: 1 },
        ]}
      >
        {isSelected ? <View pointerEvents="none" style={[styles.pill, { backgroundColor: colors.accent }]} /> : null}
        {leading ? (
          row.disclosure === undefined && chevron
            ? <Press accessible={false} focusable={false} onPress={() => expand(row, !row.expanded)} style={styles.chevron}>{chevron}</Press>
            : <View style={styles.chevron}>{chevron}</View>
        ) : null}
        {row.element ? <View style={styles.custom}>{row.element}</View> : (
          <>
            {row.symbol ? <View style={styles.symbol}><Icon color={row.symbolColor ?? text} name={row.symbol} size={Math.max(row.symbolSize ?? 14, 16)} /></View> : null}
            <Text numberOfLines={1} selectable={false} style={[row.group ? windowsType.bodyStrong : windowsType.body, styles.label, { color: text }]}>{row.label}</Text>
          </>
        )}
        {row.count === undefined ? null : <Text selectable={false} style={[windowsType.caption, { color: colors.textSecondary }]}>{row.count.toLocaleString()}</Text>}
        {row.group ? chevron : null}
      </Press>
    );
  };
  const sourceOf = (id: string) => (dragSource ? dragSource(id) : onFileDrop && absolutePath.test(id) ? { files: [id] } : undefined);
  // Each row takes files by itself, so that the app hears which one it was.
  const renderItem = ({ item }: { item: Row }) => {
    const source = sourceOf(item.id);
    if (!onFileDrop && !source) return renderRow({ item });
    return (
      <DragDropView
        acceptedOperations={!onFileDrop ? [] : dragging ? ["move"] : ["copy"]}
        acceptedTypes={["files"]}
        onDragEnd={() => setDragging(false)}
        onDragEnter={() => setDropId(item.id)}
        onDragLeave={() => setDropId((current) => (current === item.id ? undefined : current))}
        onDragStart={() => setDragging(true)}
        onDrop={({ files }) => { setDropId(undefined); if (files?.length) onFileDrop?.({ duplicate: getPressedModifiers().control, id: item.id, paths: [...files] }); }}
        source={source}
        sourceOperations={source && ["move", "copy"]}
      >
        {renderRow({ item })}
      </DragDropView>
    );
  };

  const reportLayout = useRefValue(onContentLayout);
  const [layout, setLayout] = useState<SidebarContentLayoutEvent>();
  useEffect(() => { if (layout) reportLayout.current?.(layout); }, [layout, reportLayout]);

  const list = optionalList();
  if (!list) return <View {...rest} ref={control.ref} style={style}>{entries.map(({ element, id, label }) => element ?? <Text key={id}>{label}</Text>)}</View>;
  return (
    <View {...rest} ref={control.ref} style={[styles.fill, listStyle === "plain" && { backgroundColor: colors.content }, style]} {...{ onKeyDown: keyDown }}>
      <list.LegendList
        alwaysRender={alwaysRender}
        contentContainerStyle={[styles.content, { paddingTop: contentInsetTop + 4 }]}
        data={rows}
        estimatedItemSize={Math.max(defaultRowHeight, minimumRowHeight) + rowGap}
        extraData={[selected, currentId, colors, contextMenuTargetId, dragSource, dragging, dropId, onFileDrop]}
        getFixedItemSize={(row) => { const height = heightOf(row, defaultRowHeight); return height === undefined ? undefined : height + rowGap; }}
        keyExtractor={idOf}
        recycleItems={false}
        onContentSizeChange={(width, height) => setLayout((previous) => (previous?.width === width && previous.height === height ? previous : { height, width }))}
        ref={listRef}
        renderItem={renderItem}
        style={styles.fill}
      />
    </View>
  );
}

const rowGap = 2;
const styles = StyleSheet.create({
  auto: { minHeight: minimumRowHeight },
  chevron: { alignItems: "center", alignSelf: "stretch", justifyContent: "center", marginLeft: -4, width: 20 },
  content: { paddingBottom: 4 },
  custom: { flex: 1, minWidth: 0 },
  fill: { flex: 1 },
  inset: { borderRadius: windowsRadius.control, marginHorizontal: 4 },
  label: { flex: 1 },
  pill: { borderRadius: 1.5, height: 16, left: 0, position: "absolute", width: 3 },
  plain: {},
  row: { alignItems: "center", flexDirection: "row", gap: 8, marginVertical: rowGap / 2, paddingRight: 12 },
  symbol: { alignItems: "center", width: 18 },
});
