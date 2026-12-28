import { SparkError } from "@legendapp/spark-desktop-app/src/contracts";
import { callback, finite, identifier } from "../specialized";
import type { TableColumn, TableProps, TableRow } from "./index";
const columnKeys = ["id", "title", "width", "minWidth", "maxWidth", "alignment", "monospacedDigits", "secondary"];
function validate(columns: readonly TableColumn[], rows: readonly TableRow[]) {
  if (!Array.isArray(columns) || !columns.length) throw new SparkError("E_INVALID_ARGUMENT", "A table needs at least one column");
  const columnIds = new Set<string>();
  for (const column of columns) {
    if (!column || typeof column !== "object") throw new SparkError("E_INVALID_ARGUMENT", "Expected a table column");
    for (const key of Object.keys(column)) if (!columnKeys.includes(key)) throw new SparkError("E_UNSUPPORTED_OPTION", `Unknown table column option: ${key}`);
    identifier(column.id, "column ID");
    if (columnIds.has(column.id)) throw new SparkError("E_INVALID_ARGUMENT", "Table column IDs must be unique"); columnIds.add(column.id);
    if (typeof column.title !== "string") throw new SparkError("E_INVALID_ARGUMENT", "Expected a column title");
    for (const key of ["width", "minWidth", "maxWidth"] as const) if (column[key] !== undefined) finite(column[key], `column ${key}`, 1, 20000);
    if ((column.minWidth ?? 0) > (column.maxWidth ?? Infinity) || (column.width !== undefined && (column.width < (column.minWidth ?? 0) || column.width > (column.maxWidth ?? Infinity)))) throw new SparkError("E_INVALID_ARGUMENT", "Column width is outside its limits");
    if (column.alignment !== undefined && !["leading", "center", "trailing"].includes(column.alignment)) throw new SparkError("E_INVALID_ARGUMENT", "Invalid column alignment");
    for (const key of ["monospacedDigits", "secondary"] as const) if (column[key] !== undefined && typeof column[key] !== "boolean") throw new SparkError("E_INVALID_ARGUMENT", `Column ${key} must be boolean`);
  }
  if (!Array.isArray(rows)) throw new SparkError("E_INVALID_ARGUMENT", "Expected table rows");
  const rowIds = new Set<string>();
  for (const row of rows) {
    if (!row || typeof row !== "object" || !row.values || typeof row.values !== "object") throw new SparkError("E_INVALID_ARGUMENT", "Expected table rows with values");
    identifier(row.id, "row ID");
    if (rowIds.has(row.id)) throw new SparkError("E_INVALID_ARGUMENT", "Table row IDs must be unique"); rowIds.add(row.id);
    for (const [key, value] of Object.entries(row.values)) {
      if (!columnIds.has(key)) throw new SparkError("E_INVALID_ARGUMENT", `Row value for unknown column: ${key}`);
      if (typeof value !== "string") throw new SparkError("E_INVALID_ARGUMENT", "Table cell values must be strings");
    }
  }
}
/** The selected IDs. */
export function validateTable({ columns, rows, selectedId, selectedIds, headerVisible = true, alternatingRows = false, rowHeight, onSelectionChange, onColumnResize, onDoubleClick }: TableProps): readonly string[] {
  validate(columns, rows);
  if (typeof headerVisible !== "boolean" || typeof alternatingRows !== "boolean") throw new SparkError("E_INVALID_ARGUMENT", "headerVisible and alternatingRows must be boolean");
  if (rowHeight !== undefined) finite(rowHeight, "row height", 1, 1000);
  if (typeof onSelectionChange !== "function") throw new SparkError("E_INVALID_ARGUMENT", "Expected onSelectionChange");
  callback(onDoubleClick, "double-click");
  callback(onColumnResize, "column resize");
  const multiple = selectedIds !== undefined;
  if (multiple === (selectedId !== undefined)) throw new SparkError("E_INVALID_ARGUMENT", "Pass exactly one of selectedId and selectedIds");
  const selection = multiple ? selectedIds : selectedId === null ? [] : [selectedId];
  if (!Array.isArray(selection) || selection.some(id => typeof id !== "string")) throw new SparkError("E_INVALID_ARGUMENT", "Selected IDs must be strings");
  return selection;
}
