/** The rows of a sidebar, whose children follow their parents. */
export interface TreeEntry { id: string; parentId?: string; selectable: boolean }
export type VisibleRow<Entry extends TreeEntry> = Entry & { depth: number; parent: boolean; expanded: boolean };

/** Rows whose parents are all open. */
export function visibleRows<Entry extends TreeEntry>(entries: readonly Entry[], collapsed: ReadonlySet<string>): VisibleRow<Entry>[] {
  const parents = new Set(entries.map(({ parentId }) => parentId));
  const depths = new Map<string, number>();
  const rows: VisibleRow<Entry>[] = [];
  for (const entry of entries) {
    const parentDepth = entry.parentId === undefined ? -1 : depths.get(entry.parentId);
    // Its parent is hidden or closed.
    if (parentDepth === undefined || (entry.parentId !== undefined && collapsed.has(entry.parentId))) continue;
    depths.set(entry.id, parentDepth + 1);
    rows.push({ ...entry, depth: parentDepth + 1, expanded: !collapsed.has(entry.id), parent: parents.has(entry.id) });
  }
  return rows;
}

/** The row an arrow, Home, End or Page key goes to. Rows that cannot be selected are passed over. */
export function rowForKey(rows: readonly TreeEntry[], currentId: string | undefined, key: string, page: number): string | undefined {
  const selectable = rows.filter((row) => row.selectable);
  const at = rows.findIndex(({ id }) => id === currentId);
  // The keyboard can also be at a section's title, which lies between two of these.
  const current = rows.slice(0, Math.max(0, at)).filter((row) => row.selectable).length;
  const last = selectable.length - 1;
  const target = { ArrowDown: rows[at]?.selectable ? current + 1 : current, ArrowUp: at < 0 ? last : current - 1, End: last, Home: 0, PageDown: current + page, PageUp: current - page }[key];
  return target === undefined ? undefined : selectable[Math.min(last, Math.max(0, target))]?.id;
}

/** The next row that begins with what was typed, starting after the current one, or at it while the text grows. */
export function rowForText(rows: readonly (TreeEntry & { label?: string })[], currentId: string | undefined, text: string): string | undefined {
  const selectable = rows.filter((row) => row.selectable && row.label !== undefined);
  const from = Math.max(0, selectable.findIndex(({ id }) => id === currentId) + (text.length === 1 ? 1 : 0));
  const wanted = text.toLocaleLowerCase();
  return [...selectable.slice(from), ...selectable.slice(0, from)].find(({ label }) => label!.toLocaleLowerCase().startsWith(wanted))?.id;
}

export interface RowSelection { ids: string[]; anchor: string }
/** Ctrl adds or removes one row, and Shift takes every row from the last plain choice. */
export function selectRow(rows: readonly TreeEntry[], selected: readonly string[], anchor: string | undefined, id: string, { control, shift }: { control: boolean; shift: boolean }): RowSelection {
  if (shift && anchor !== undefined) {
    const [from, to] = [rows.findIndex((row) => row.id === anchor), rows.findIndex((row) => row.id === id)].sort((a, b) => a - b);
    if (from >= 0) {
      const range = rows.slice(from, to + 1).filter((row) => row.selectable).map((row) => row.id);
      return { anchor, ids: control ? [...new Set([...selected, ...range])] : range };
    }
  }
  if (control) return { anchor: id, ids: selected.includes(id) ? selected.filter((other) => other !== id) : [...selected, id] };
  return { anchor: id, ids: [id] };
}
