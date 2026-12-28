import { type RefObject, useEffect, useRef, useState } from "react";
import { type FocusEvent, StyleSheet, View } from "react-native";

import { arrowSteps, Button, byKeyboard, keepsKeys, type KeyEvent } from "../controls/controls";
import { useRefValue } from "../hooks";
import { useLayers } from "../layers";
import { type NativeMenuItem, onShellEvent, setAccessKeys, showMenu } from "../native/shell";
import { useWindowsTheme } from "../theme";
import { useChoiceKeys } from "../useKeyFocus";
import type { AppMenus } from "./appMenus";

const barKeys = keepsKeys([...Object.keys(arrowSteps), "Escape"]);
const report = (error: unknown) => { console.error(error); };
const measure = (view: View) => new Promise<{ x: number; y: number }>((resolve) => { view.measureInWindow((x, y, _width, height) => resolve({ x, y: y + height })); });

interface Bar {
  buttons: RefObject<(View | null)[]>;
  collapsed: boolean;
  dark: boolean;
  leave: () => Promise<void>;
  menus: AppMenus;
  setOpen: (index: number | null) => void;
  shown: RefObject<number>;
  windowId: string;
}

/** Shows a menu, then the ones the arrow keys go to from it, and runs the command that is chosen. */
async function showMenus({ buttons, collapsed, dark, leave, menus: { choose, items: menus }, setOpen, shown, windowId }: Bar, index: number, keyboard: boolean) {
  const turn = ++shown.current;
  try {
    for (let current: number | undefined = index; current !== undefined;) {
      const button = buttons.current[collapsed ? 0 : current];
      if (!button) return;
      const items: readonly NativeMenuItem[] = collapsed ? menus : menus[current].items ?? [];
      setOpen(current);
      const result = await showMenu({ ...(await measure(button)), dark, items, keyboard, menuBar: !collapsed, windowId });
      if (turn !== shown.current) return;
      if ("navigate" in result) {
        current = (current + (result.navigate === "left" ? -1 : 1) + menus.length) % menus.length;
        keyboard = true;
        buttons.current[current]?.focus();
        continue;
      }
      await leave();
      if ("key" in result) choose(result.key, windowId);
      current = undefined;
    }
  } finally {
    if (turn === shown.current) setOpen(null);
  }
}

/** The app's menus, as in WinUI's MenuBar. A narrow window gets one button that holds them all. */
export function MenuBar({ collapsed, menus, windowId }: { collapsed: boolean; menus: AppMenus; windowId: string }) {
  const { dark } = useWindowsTheme();
  const layers = useLayers();
  const { items } = menus;
  const [open, setOpen] = useState<number | null>(null);
  const buttons = useRef<(View | null)[]>([]);
  /** Counts the menus shown, because the one the pointer moves to takes over from the one before. */
  const shown = useRef(0);
  /** What had the keyboard before the bar. It gets it back before a command runs, because Paste and the like act on it. */
  const before = useRef<View | undefined>(undefined);
  const leave = async () => {
    // A press on another control closes a menu as well, and the keyboard is there then. A letter with Alt leaves it where it was.
    if (!buttons.current.includes(layers?.focused ?? null)) return;
    before.current?.focus();
    // React Native moves the focus only after the current turn.
    await new Promise((resolve) => { setTimeout(resolve, 0); });
  };
  const keys = useChoiceKeys();
  const watch = { ...keys, onFocusCapture: (event: FocusEvent) => {
    keys.onFocusCapture(event);
    const last = layers?.before;
    if (!last || !buttons.current.includes(last)) before.current = last;
  } };

  const show = (index: number, keyboard: boolean) => showMenus({ buttons, collapsed, dark, leave, menus, setOpen, shown, windowId }, index, keyboard);
  const latest = useRefValue(show);

  const letters = collapsed ? "" : items.map(({ accessKey }) => accessKey ?? " ").join("");
  const empty = !items.length;
  useEffect(() => { if (!empty) void setAccessKeys(windowId, letters).catch(report); }, [empty, letters, windowId]);
  useEffect(() => {
    const subscription = onShellEvent("sparkWindowsMenuKey", (event) => {
      if (event.windowId !== windowId) return;
      const index = event.letter ? letters.indexOf(event.letter.toLocaleUpperCase()) : -1;
      if (index >= 0) void latest.current(index, true).catch(report);
      // Alt by itself goes to the bar, where the arrow keys move along it.
      else if (!event.letter) buttons.current[0]?.focus();
    });
    return () => subscription.remove();
  }, [latest, letters, windowId]);

  if (empty) return null;
  if (collapsed) return <View {...watch}><Button accessibilityLabel="Menu" expanded={open !== null} icon={0xe700} onPress={(event) => { void show(0, byKeyboard(event)).catch(report); }} ref={(view) => { buttons.current[0] = view; }} selected={open !== null} style={styles.button} tooltip="Menu" variant="subtle" /></View>;
  return (
    <View {...watch} accessibilityLabel="Menu bar" accessibilityRole="menubar" style={styles.bar}>
      {items.map((menu, index) => (
        <View
          key={menu.key}
          {...{ keyDownEvents: barKeys, onKeyDown: ({ nativeEvent: { key } }: KeyEvent) => {
            if (key === "ArrowDown") void show(index, true).catch(report);
            else if (key === "Escape") void leave().catch(report);
            else if (key === "ArrowLeft" || key === "ArrowRight") buttons.current[(index + (key === "ArrowLeft" ? -1 : 1) + items.length) % items.length]?.focus();
          } }}
        >
          <Button accessibilityRole="menuitem" disabled={!menu.enabled} expanded={open === index} label={menu.label} onHoverIn={() => { if (open !== null && open !== index && menu.enabled) void show(index, false).catch(report); }} onPress={(event) => { void show(index, byKeyboard(event)).catch(report); }} ref={(view) => { buttons.current[index] = view; }} selected={open === index} style={styles.button} variant="subtle" />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { alignItems: "center", flexDirection: "row" },
  button: { paddingHorizontal: 10 },
});
