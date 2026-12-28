import type { ToolbarItem, ToolbarMenuItem } from "@legendapp/spark-desktop-app/src/contracts/windowChrome";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, Text, type TextInput, View } from "react-native";

import { Button, byKeyboard, keepsKeys, type KeyEvent, ProgressBar, Segmented, TextBox } from "../controls/controls";
import { iconError } from "../controls/Icon";
import { Spinner } from "../controls/Spinner";
import { symbolDrawing } from "../core/symbols";
import { windowsType } from "../core/theme";
import { type NativeMenuItem, showMenu } from "../native/shell";
import { useWindowsTheme } from "../theme";
import { chromeOf } from "./chrome";

type Item<Type extends ToolbarItem["type"]> = Extract<ToolbarItem, { type: Type }>;
const report = (error: unknown) => { console.error(error); };
const sliderSteps = 5;
const searchKeys = keepsKeys(["Enter", "Escape"]);

/** Menus can show the symbols that the icon font has, but not the few that are drawn. */
function menuIcon(name: string | undefined): string | undefined {
  const drawing = name === undefined ? undefined : symbolDrawing(name);
  return typeof drawing === "number" ? String.fromCharCode(drawing) : undefined;
}
/** A symbol that Windows has a picture for. Without one a control shows its label. */
export const known = (symbol: string | undefined) => (symbol !== undefined && !iconError(symbol) ? symbol : undefined);
/** Windows menus have no sliders, so one becomes a submenu of values. */
function menuItems(items: readonly ToolbarMenuItem[]): NativeMenuItem[] {
  return items.filter((item) => item.type === "separator" || !item.hidden).map((item, index) => {
    if (item.type === "separator") return { enabled: false, key: `separator:${index}`, label: "", type: "separator" };
    const base = { enabled: !item.disabled, icon: menuIcon(item.icon?.name), key: `item:${item.id}`, label: item.label };
    if (item.type !== "slider") return { ...base, checked: item.type === "checkbox" ? item.checked : undefined, type: item.type };
    const values = Array.from({ length: sliderSteps + 1 }, (_, step) => Math.round(item.min + ((item.max - item.min) * step) / sliderSteps));
    return {
      ...base, type: "submenu",
      items: [...new Set([...values, item.value])].sort((a, b) => a - b).map((value) => ({ checked: value === item.value, enabled: true, key: `value:${value}:${item.id}`, label: `${value}${item.suffix ?? ""}`, type: "radio" as const })),
    };
  });
}

function MenuButton({ item, windowId }: { item: Item<"menu"> | Item<"popup">; windowId: string }) {
  const { dark } = useWindowsTheme();
  const button = useRef<View>(null);
  const [open, setOpen] = useState(false);
  const options: NativeMenuItem[] = item.type === "popup" ? item.options.map(({ label, symbol, value }) => ({ checked: value === item.value, enabled: true, icon: menuIcon(symbol), key: `option:${value}`, label, type: "radio" })) : [];
  const extra = menuItems(item.items ?? []);
  const show = (keyboard: boolean) => button.current?.measureInWindow((x, y, _width, height) => {
    setOpen(true);
    void showMenu({ dark, keyboard, items: options.length && extra.length ? [...options, { enabled: false, key: "options", label: "", type: "separator" }, ...extra] : [...options, ...extra], windowId, x, y: y + height }).then((result) => {
      if (!("key" in result)) return;
      const [, kind, rest] = /^(option|item|value):(.*)$/s.exec(result.key)!;
      const event = { itemId: item.id, windowId };
      if (kind === "option") chromeOf(windowId).emit({ ...event, type: "toolbarSelectionChanged", value: rest });
      else if (kind === "item") chromeOf(windowId).emit({ ...event, action: { itemId: rest, type: "action" }, type: "toolbarMenuAction" });
      else chromeOf(windowId).emit({ ...event, action: { itemId: rest.slice(rest.indexOf(":") + 1), type: "valueChanged", value: Number.parseFloat(rest) }, type: "toolbarMenuAction" });
    }).catch(report).finally(() => setOpen(false));
  });
  const chosen = item.type === "popup" ? item.options.find(({ value }) => value === item.value) : undefined;
  const label = item.type === "popup" ? chosen?.label ?? item.label : item.label;
  return (
    <Button
      accessibilityLabel={item.label ?? item.tooltip} chevron disabled={item.disabled} expanded={open} icon={known(item.type === "menu" ? item.symbol : chosen?.symbol)}
      label={label} onPress={(event) => show(byKeyboard(event))} ref={button} selected={open} style={[styles.menuButton, item.width !== undefined && { maxWidth: undefined, width: item.width }]} tooltip={item.tooltip} variant="subtle"
    />
  );
}

function SearchItem({ item, windowId }: { item: Item<"search">; windowId: string }) {
  const [text, setText] = useState(item.value ?? "");
  const input = useRef<TextInput>(null);
  const store = chromeOf(windowId);
  useEffect(() => { if (item.value !== undefined) setText(item.value); }, [item.value]);
  const send = (kind: "toolbarSearchChanged" | "toolbarSearchSubmitted", value: string, shiftKey = false) => store.emit({ itemId: item.id, shiftKey, type: kind, value, windowId });
  useEffect(() => store.addSearch(item.id, { focus: () => input.current?.focus(), setText }), [item.id, store]);
  return (
    <View {...{ keyDownEvents: searchKeys, onKeyDown: ({ nativeEvent: { key, shiftKey = false } }: KeyEvent) => {
      if (key === "Enter") send("toolbarSearchSubmitted", text, shiftKey);
      else if (key !== "Escape") return;
      else if (text) { setText(""); send("toolbarSearchChanged", ""); }
      else input.current?.blur();
    } }} style={[styles.search, { width: item.width ?? 220 }]}
    >
      <TextBox accessibilityLabel={item.label ?? item.placeholder ?? "Search"} disabled={item.disabled} onChangeText={(value) => { setText(value); send("toolbarSearchChanged", value); }} placeholder={item.placeholder ?? "Search"} ref={input} style={styles.searchBox} value={text} variant="search" />
    </View>
  );
}

export function ToolbarControl({ item, windowId }: { item: ToolbarItem; windowId: string }) {
  const { colors } = useWindowsTheme();
  const store = chromeOf(windowId);
  switch (item.type) {
    case "button":
      // Windows shows a known picture alone and names it in its tooltip.
      return <Button accessibilityLabel={item.label} disabled={item.disabled} icon={known(item.symbol)} label={known(item.symbol) ? undefined : item.label} onPress={() => store.emit({ itemId: item.id, type: "toolbarAction", windowId })} tooltip={item.tooltip ?? item.label} variant="subtle" />;
    case "menu": case "popup": return <MenuButton item={item} windowId={windowId} />;
    case "label": return <Text numberOfLines={1} selectable={false} style={[windowsType.body, styles.label, { color: colors.textSecondary, width: item.width }]}>{item.text}</Text>;
    case "search": return <SearchItem item={item} windowId={windowId} />;
    case "segmented": {
      const [only, another] = item.segments;
      // One segment is an on/off button. Pressing the selected choice does nothing in a group, but turns this off.
      if (only && !another) return <Button accessibilityLabel={only.label} icon={known(only.symbol)} label={known(only.symbol) ? undefined : only.label} onPress={() => store.emit({ itemId: item.id, type: "toolbarSelectionChanged", value: only.value, windowId })} selected={only.value === item.value} tooltip={only.label} variant="subtle" />;
      return <Segmented accessibilityLabel={item.label} compact iconsOnly onValueChange={(value) => store.emit({ itemId: item.id, type: "toolbarSelectionChanged", value, windowId })} options={item.segments} value={item.value} />;
    }
    case "progress": return item.variant === "spinner" ? <Spinner accessibilityLabel={item.label} size={16} value={item.value} /> : <ProgressBar accessibilityLabel={item.label} style={{ width: item.width ?? 100 }} value={item.value} />;
  }
}

const styles = StyleSheet.create({
  label: { paddingHorizontal: 4 },
  // In a narrow window these two make room for the rest of the bar. Once one reaches its minimum, Yoga gives both their full width.
  menuButton: { flexShrink: 1, maxWidth: 240, minWidth: 48 },
  search: { flexShrink: 1, minWidth: 48 },
  searchBox: { width: "100%" },
});
