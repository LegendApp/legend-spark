import { useMemo, useState } from "react";
import { Text, View, type NativeSyntheticEvent } from "react-native";
import { SparkError } from "@legendapp/spark-desktop-app/src/contracts";
import { useControl } from "../control";
import { macosViewAvailability, type SpecializedViewProps } from "../specialized";
import NativeTable from "./TableNativeComponent";
import { validateTable } from "./validation";
export interface TableColumn {
  id: string;
  /** Header title. */
  title: string;
  /** Fixed width (the user can still resize it). Columns without one share the remaining width. */
  width?: number;
  minWidth?: number;
  maxWidth?: number;
  /** Text alignment of the header and cells: `leading` (default), `center` or `trailing`. */
  alignment?: "leading" | "center" | "trailing";
  /** Tabular digits, for numbers, dates and hashes. */
  monospacedDigits?: boolean;
  /** The system's secondary text color, for supporting columns such as an author or date. */
  secondary?: boolean;
}
export interface TableRow {
  id: string;
  /** Cell text by column ID; a missing value is an empty cell. */
  values: Readonly<Record<string, string>>;
}
export interface TableSelectionEvent { id: string | null; ids: string[] }
export interface TableColumnResizeEvent { id: string; width: number }
export interface TableBaseProps extends Omit<SpecializedViewProps, "children"> {
  columns: readonly TableColumn[];
  rows: readonly TableRow[];
  /** Hides the column header. Defaults to true (shown). */
  headerVisible?: boolean;
  /** Alternating row backgrounds instead of vertical grid lines. */
  alternatingRows?: boolean;
  /** Row height in points; defaults to the system's row size. */
  rowHeight?: number;
  onSelectionChange: (event: TableSelectionEvent) => void;
  onColumnResize?: (event: TableColumnResizeEvent) => void;
  onDoubleClick?: (event: { id: string }) => void;
  children?: never;
}
/** `selectedId` selects one row; `selectedIds` enables multiple selection (⌘/⇧-click). */
export type TableSelectionProps = { selectedId: string | null; selectedIds?: never } | { selectedIds: readonly string[]; selectedId?: never };
export type TableProps = TableBaseProps & TableSelectionProps;
export function getTableAvailability() { return macosViewAvailability("SparkTable"); }
/** AppKit's NSTableView with a header and text columns. Only visible rows have cells, so long tables stay cheap. */
export function Table(props: TableProps) {
  const { columns, rows, selectedId, selectedIds, headerVisible = true, alternatingRows = false, rowHeight, onSelectionChange, onColumnResize, onDoubleClick, ref, onError, style, ...rest } = props;
  const selection = validateTable(props), multiple = selectedIds !== undefined;
  const control = useControl({ ref, onError }, getTableAvailability());
  const [revision, revise] = useState(0);
  const columnsJson = useMemo(() => JSON.stringify(columns), [columns]);
  const rowsJson = useMemo(() => JSON.stringify(rows), [rows]);
  function selectionChanged(event: NativeSyntheticEvent<{ id: string; idsJson: string }>) {
    if (!control.active()) return;
    let ids: string[];
    try { ids = JSON.parse(event.nativeEvent.idsJson); if (!Array.isArray(ids) || ids.some(id => typeof id !== "string")) throw new Error("Expected row IDs"); }
    catch (cause) { control.error(new SparkError("E_INVALID_DATA", "Invalid table selection", { cause })); return; }
    // A click can land on rows a newer render already removed; report only the rows still present.
    const present = new Set(rows.map(row => row.id));
    ids = ids.filter(id => present.has(id));
    revise(value => value + 1);
    onSelectionChange({ id: present.has(event.nativeEvent.id) ? event.nativeEvent.id : ids[0] ?? null, ids });
  }
  function columnResized(event: NativeSyntheticEvent<TableColumnResizeEvent>) {
    if (!control.active() || !onColumnResize) return;
    const { id, width } = event.nativeEvent ?? {};
    if (typeof id !== "string" || typeof width !== "number" || !Number.isFinite(width) || width <= 0) {
      control.error(new SparkError("E_INVALID_DATA", "Invalid table column resize"));
      return;
    }
    if (columns.some(column => column.id === id)) onColumnResize({ id, width });
  }
  if (control.failed) return <View {...rest} ref={control.ref} style={style} accessibilityRole="list">
    {rows.map(row => <Text key={row.id} accessibilityState={{ selected: selection.includes(row.id) }}>{columns.map(column => row.values[column.id] ?? "").join("  ")}</Text>)}
  </View>;
  return <NativeTable {...rest} ref={control.ref} style={style} columnsJson={columnsJson} rowsJson={rowsJson} selectedIdsJson={JSON.stringify(selection)} selectionRevision={revision}
    allowsMultipleSelection={multiple} headerVisible={headerVisible} alternatingRows={alternatingRows} rowHeight={rowHeight ?? 0}
    reportsColumnResize={onColumnResize !== undefined} onTableColumnResize={onColumnResize ? columnResized : undefined}
    onTableSelectionChange={selectionChanged} onTableDoubleClick={event => { if (control.active() && rows.some(row => row.id === event.nativeEvent.id)) onDoubleClick?.({ id: event.nativeEvent.id }); }} />;
}
