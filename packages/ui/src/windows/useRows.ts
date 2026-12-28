import type { LegendListRef } from "@legendapp/list/react-native";
import { getPressedModifiers, keepsKeys } from "@legendapp/spark-windows-shell";
import { useRef, useState } from "react";
import type { View } from "react-native";

import { rowForKey, selectRow, type TreeEntry } from "./rows";

const pageRows = 10;
const doubleClickTime = 500;
const rowKeys = ["ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"];
const keptKeys = keepsKeys([...rowKeys, "ArrowLeft", "ArrowRight"]);

export interface RowKey { key: string; altKey?: boolean; ctrlKey?: boolean; shiftKey?: boolean }
interface RowsOptions {
  rows: readonly TreeEntry[];
  selected: readonly string[];
  multiple: boolean;
  /** False when the arrow keys only move the focus, and Enter chooses. */
  follow?: boolean;
  onSelectionChange: (event: { id: string | null; ids: string[] }) => void;
  onDoubleClick?: (event: { id: string }) => void;
}
/** Selection for a list of rows. Focus moves with the arrow keys, so only the current row is a tab stop. */
export function useRows({ follow = true, multiple, onDoubleClick, onSelectionChange, rows, selected }: RowsOptions) {
  const listRef = useRef<LegendListRef>(null);
  const views = useRef(new Map<string, View>());
  /** The row that gets the keyboard once it can take it. */
  const awaited = useRef<string | undefined>(undefined);
  const anchor = useRef<string | undefined>(undefined);
  const lastPress = useRef({ id: "", time: 0 });
  const [focusedId, setFocusedId] = useState<string>();
  const has = (id: string | undefined) => id !== undefined && rows.some((row) => row.id === id);
  const currentId = has(focusedId) ? focusedId : selected.find(has) ?? rows.find(({ selectable }) => selectable)?.id;
  const currentIndex = rows.findIndex(({ id }) => id === currentId);

  const choose = (ids: string[], id: string | null) => {
    if (ids.length === selected.length && ids.every((other) => selected.includes(other))) return;
    onSelectionChange({ id, ids });
  };
  const select = (id: string, modifiers: { control: boolean; shift: boolean }) => {
    const next = multiple ? selectRow(rows, selected, anchor.current ?? selected[0], id, modifiers) : { anchor: id, ids: [id] };
    anchor.current = next.anchor;
    setFocusedId(id);
    choose(next.ids, next.ids.includes(id) ? id : next.ids[0] ?? null);
  };
  /** Only the current row can have the keyboard, so another one waits until React has made it that. */
  const focusRow = (id: string) => {
    const view = id === currentId ? views.current.get(id) : undefined;
    if (view) view.focus(); else awaited.current = id;
  };
  const goTo = (id: string, shift = false) => {
    if (follow) select(id, { control: false, shift }); else setFocusedId(id);
    void listRef.current?.scrollIndexIntoView({ animated: false, index: rows.findIndex((row) => row.id === id) });
    focusRow(id);
  };
  /** Another press now would be a double click. */
  const pressedLast = (id: string) => lastPress.current.id === id && Date.now() - lastPress.current.time < doubleClickTime;
  return {
    currentId, currentIndex, goTo, listRef,
    /** Whether the key was one that moves between rows, or Ctrl+A. */
    handleKey({ ctrlKey, key, shiftKey }: RowKey) {
      if (multiple && ctrlKey && key.toLowerCase() === "a") {
        choose(rows.filter(({ selectable }) => selectable).map(({ id }) => id), currentId ?? null);
        return true;
      }
      if (!rowKeys.includes(key)) return false;
      const next = rowForKey(rows, currentId, key, pageRows);
      if (next !== undefined) goTo(next, shiftKey);
      return true;
    },
    pressedLast,
    press(id: string) {
      const double = pressedLast(id);
      focusRow(id);
      lastPress.current = double ? { id: "", time: 0 } : { id, time: Date.now() };
      if (double) onDoubleClick?.({ id }); else select(id, getPressedModifiers());
    },
    /** The current row stays mounted while it is scrolled away, so it keeps the keyboard. */
    alwaysRender: currentIndex < 0 ? undefined : { indices: [currentIndex] },
    rowProps: (id: string) => ({
      focusable: id === currentId,
      keyDownEvents: keptKeys,
      onFocus: () => { awaited.current = undefined; setFocusedId(id); },
      ref: (view: View | null) => {
        if (!view) { views.current.delete(id); return; }
        views.current.set(id, view);
        if (awaited.current !== id || id !== currentId) return;
        awaited.current = undefined;
        view.focus();
      },
    }),
  };
}
