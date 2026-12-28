import type { Availability } from "@legendapp/spark-desktop-app/src/contracts";
import { Press, useStableCallback, useWindowsTheme, windowsRadius, windowsType } from "@legendapp/spark-windows-shell";
import { useMemo, useRef, useState } from "react";
import { type NativeSyntheticEvent, PanResponder, StyleSheet, Text, type TextStyle, View, type ViewStyle } from "react-native";

import { useControl } from "../control";
import { listAvailability, optionalList } from "../windows/list";
import { type RowKey, useRows } from "../windows/useRows";
import type { TableColumn, TableProps, TableRow } from "./index";
import { validateTable } from "./validation";

export type * from "./index";
export const getTableAvailability: () => Availability = listAvailability;

const minimumWidth = 40;
const defaultWidth = 80;
const headerHeight = 32;
const minimumRowHeight = 32;
const textAlign = { center: "center", leading: "left", trailing: "right" } as const;
const clampWidth = ({ maxWidth = Infinity, minWidth = minimumWidth }: TableColumn, width: number) => Math.min(maxWidth, Math.max(minWidth, width));

function ColumnEdge({ column, onResize, width }: { column: TableColumn; width: () => number; onResize: (width: number, done: boolean) => void }) {
  const { colors } = useWindowsTheme();
  const widthNow = useStableCallback(width);
  const resize = useStableCallback((next: number, done: boolean) => onResize(clampWidth(column, next), done));
  const [responder] = useState(() => {
    let start = 0;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: () => { start = widthNow(); },
      onPanResponderMove: (_event, { dx }) => { resize(start + dx, false); },
      onPanResponderRelease: (_event, { dx }) => { if (dx) resize(start + dx, true); },
      onPanResponderTerminationRequest: () => false,
    });
  });
  return <View {...responder.panHandlers} style={[styles.edge, { cursor: "ew-resize" } as unknown as ViewStyle]}><View style={[styles.edgeLine, { backgroundColor: colors.divider }]} /></View>;
}

const idOf = ({ id }: { id: string }) => id;

/** A details list, as in File Explorer. */
export function Table(props: TableProps) {
  const selected = validateTable(props);
  const { alternatingRows = false, columns, headerVisible = true, onColumnResize, onDoubleClick, onError, onSelectionChange, ref, rowHeight, rows, selectedId: _selectedId, selectedIds, style, ...rest } = props;
  const control = useControl({ onError, ref }, listAvailability());
  const { colors, highContrast } = useWindowsTheme();
  const [widths, setWidths] = useState<Readonly<Record<string, number>>>({});
  const measured = useRef<Record<string, number>>({});
  const height = Math.max(rowHeight ?? 0, minimumRowHeight);
  const entries = useMemo(() => rows.map(({ id }) => ({ id, selectable: true })), [rows]);
  const { alwaysRender, currentId, handleKey, listRef, press, rowProps } = useRows({ multiple: selectedIds !== undefined, onDoubleClick, onSelectionChange, rows: entries, selected });
  const keyDown = ({ nativeEvent }: NativeSyntheticEvent<RowKey>) => {
    if (!handleKey(nativeEvent) && nativeEvent.key === "Enter" && currentId !== undefined) onDoubleClick?.({ id: currentId });
  };

  const cell = (column: TableColumn): ViewStyle => {
    const width = widths[column.id] ?? column.width;
    return width === undefined ? { flexBasis: defaultWidth, flexGrow: 1, maxWidth: column.maxWidth, minWidth: column.minWidth ?? minimumWidth } : { width };
  };
  const cellText = ({ alignment = "leading", monospacedDigits, secondary }: TableColumn): TextStyle => ({
    color: secondary ? colors.textSecondary : colors.text, textAlign: textAlign[alignment], ...(monospacedDigits && { fontVariant: ["tabular-nums"] }),
  });
  const renderRow = ({ index, item }: { index: number; item: TableRow }) => {
    const chosen = selected.includes(item.id);
    return (
      <Press
        {...rowProps(item.id)}
        accessibilityLabel={columns.map(({ id }) => item.values[id]).filter(Boolean).join(", ")}
        role="listitem"
        accessibilityState={{ selected: chosen }}
        onPress={() => press(item.id)}
        style={({ hovered, pressed }) => [styles.row, { backgroundColor: chosen || pressed ? colors.subtleSelected : hovered ? colors.subtleHover : alternatingRows && index % 2 ? colors.controlOff : "transparent", height }, highContrast && chosen && { borderColor: colors.accent, borderWidth: 1 }]}
      >
        {chosen ? <View pointerEvents="none" style={[styles.pill, { backgroundColor: colors.accent }]} /> : null}
        {columns.map((column) => <Text key={column.id} numberOfLines={1} selectable={false} style={[windowsType.body, styles.cell, cell(column), cellText(column)]}>{item.values[column.id]}</Text>)}
      </Press>
    );
  };
  const list = optionalList();
  if (!list) return <View {...rest} accessibilityRole="list" ref={control.ref} style={style}>{rows.map((row) => <Text key={row.id} accessibilityState={{ selected: selected.includes(row.id) }}>{columns.map(({ id }) => row.values[id] ?? "").join("  ")}</Text>)}</View>;
  return (
    <View {...rest} ref={control.ref} style={[styles.table, { backgroundColor: colors.content }, style]} {...{ onKeyDown: keyDown }}>
      {headerVisible ? (
        <View style={[styles.header, { borderBottomColor: colors.divider }]}>
          {columns.map((column) => (
            <View key={column.id} onLayout={({ nativeEvent }) => { measured.current[column.id] = nativeEvent.layout.width; }} style={[styles.headerCell, cell(column)]}>
              <Text accessibilityRole="header" numberOfLines={1} selectable={false} style={[windowsType.caption, { color: colors.textSecondary, textAlign: textAlign[column.alignment ?? "leading"] }]}>{column.title}</Text>
              <ColumnEdge column={column} onResize={(width, done) => { setWidths((previous) => ({ ...previous, [column.id]: width })); if (done) onColumnResize?.({ id: column.id, width }); }} width={() => measured.current[column.id] ?? defaultWidth} />
            </View>
          ))}
        </View>
      ) : null}
      <list.LegendList
        accessibilityRole="list"
        alwaysRender={alwaysRender}
        data={rows}
        estimatedItemSize={height}
        extraData={[selected, currentId, colors, widths, columns]}
        getFixedItemSize={() => height}
        keyExtractor={idOf}
        recycleItems={false}
        ref={listRef}
        renderItem={renderRow}
        style={styles.list}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  cell: { paddingHorizontal: 12 },
  edge: { alignItems: "center", bottom: 0, justifyContent: "center", position: "absolute", right: -4, top: 0, width: 9, zIndex: 1 },
  edgeLine: { height: 16, width: 1 },
  header: { borderBottomWidth: 1, flexDirection: "row", height: headerHeight },
  headerCell: { justifyContent: "center", paddingHorizontal: 12 },
  list: { flex: 1 },
  pill: { borderRadius: 1.5, height: 16, left: 0, position: "absolute", width: 3 },
  row: { alignItems: "center", borderRadius: windowsRadius.control, flexDirection: "row" },
  table: { flex: 1 },
});
