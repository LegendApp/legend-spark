import { type ReactNode, useEffect, useState } from "react";
import { Image, type LayoutRectangle, StyleSheet, Text, View } from "react-native";

import { Button } from "../controls/controls";
import { windowsType } from "../core/theme";
import { configureTitleBar, getAppIcon, onShellEvent, type WindowState } from "../native/shell";
import { useWindowsTheme } from "../theme";
import { chromeOf, isPlain, titleBarOptions, toolbarItems, type WindowChrome } from "./chrome";
import { MenuBar } from "./MenuBar";
import { useAppMenus } from "./appMenus";
import { known, ToolbarControl } from "./Toolbar";

const iconSize = 16;
// Below this the menus share one button. A toolbar needs their room sooner.
const menuBarMinWidth = { plain: 500, withToolbar: 960 };
// Below these widths only a letter or two of a text would be left.
const titleMinWidth = 60, subtitleMinWidth = 140;
const defaultCaption: WindowState = { active: true, fullscreen: false, height: 48, left: 0, maximized: false, right: 138, scale: 1, title: "" };
const report = (error: unknown) => { console.error(error); };

/** Image sizes are in pixels, so the icon stays sharp at every scale. */
function AppIcon({ scale }: { scale: number }) {
  const [uri, setUri] = useState("");
  useEffect(() => { getAppIcon(Math.round(iconSize * scale)).then(setUri, report); }, [scale]);
  return uri ? <Image accessible={false} source={{ uri }} style={styles.icon} /> : null;
}

/** The app's menus, title and toolbar beside the system's caption buttons. It drags the window everywhere except on its controls. */
export function TitleBar({ chrome, windowId }: { chrome: WindowChrome; windowId: string }) {
  const theme = useWindowsTheme();
  const { colors } = theme;
  const menus = useAppMenus();
  const [state, setState] = useState(defaultCaption);
  const [width, setWidth] = useState(0);
  const [titleWidth, setTitleWidth] = useState(Infinity);
  const [areas, setAreas] = useState<Readonly<Record<string, LayoutRectangle>>>({});
  const { controls = [], subtitle, titleVisibility } = chrome.titleBar ?? {};
  const toolbar = toolbarItems(chrome), plain = isPlain(chrome);
  const titleVisible = titleVisibility !== "hidden";

  const bar = titleBarOptions(theme, chrome);
  // What does not fit is cut off before the caption buttons.
  const inside = Object.values(areas).map((area) => ({ ...area, width: Math.min(area.width, width - area.x) })).filter((area) => area.width > 0);
  const options = JSON.stringify({ ...bar, passthrough: inside });
  useEffect(() => {
    let disposed = false;
    configureTitleBar(windowId, JSON.parse(options)).then((next) => { if (!disposed) setState(next); }, report);
    return () => { disposed = true; };
  }, [options, windowId]);
  useEffect(() => {
    const subscription = onShellEvent("sparkWindowsFrame", (event) => { if (event.windowId === windowId) setState(JSON.parse(event.state)); });
    return () => subscription.remove();
  }, [windowId]);

  /** A part of the bar that takes clicks. */
  const interactive = (name: string, children: ReactNode, shrinks = false) => (
    <View onLayout={({ nativeEvent: { layout } }) => setAreas((previous) => ({ ...previous, [name]: layout }))} style={[styles.group, shrinks && styles.shrink]}>{children}</View>
  );
  const tools = (placement: "leading" | "trailing") => toolbar.filter((item) => (item.placement ?? "trailing") === placement).map((item) => <ToolbarControl item={item} key={item.id} windowId={windowId} />);
  const buttons = (placement: "left" | "right") => controls.filter((control) => (control.placement ?? "right") === placement).map(({ disabled, id, label, selected, symbol, tooltip }) => (
    <Button accessibilityLabel={label} disabled={disabled} icon={known(symbol)} key={id} label={known(symbol) ? undefined : label} onPress={() => chromeOf(windowId).emit({ controlId: id, type: "titleBarAction", windowId })} selected={selected} tooltip={tooltip ?? label} variant="subtle" />
  ));
  // A full-screen window with nothing to show here, such as a slide show, is all content.
  if (state.fullscreen && !titleVisible && !toolbar.length && !controls.length) return null;
  return (
    <View style={{ height: bar.height, paddingRight: state.fullscreen ? 8 : state.right }}>
      <View onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)} style={[styles.bar, { paddingLeft: state.left + 12 }]}>
        <View pointerEvents="none"><AppIcon scale={state.scale} /></View>
        {interactive("start", <>{chrome.menuBar === false ? null : <MenuBar collapsed={width < (toolbar.length ? menuBarMinWidth.withToolbar : menuBarMinWidth.plain)} menus={menus} windowId={windowId} />}{buttons("left")}{tools("leading")}</>)}
        <View onLayout={({ nativeEvent }) => setTitleWidth(nativeEvent.layout.width)} pointerEvents="none" style={[styles.title, plain && styles.leadingTitle]}>
          {titleVisible && titleWidth >= titleMinWidth ? <Text numberOfLines={1} selectable={false} style={[windowsType.caption, styles.shrink, { color: state.active ? colors.text : colors.textDisabled }]}>{chrome.title || state.title}</Text> : null}
          {subtitle && titleWidth >= subtitleMinWidth ? <Text numberOfLines={1} selectable={false} style={[windowsType.caption, styles.subtitle, { color: colors.textSecondary }]}>{subtitle}</Text> : null}
        </View>
        {interactive("end", <>{tools("trailing")}{buttons("right")}</>, true)}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { alignItems: "center", flex: 1, flexDirection: "row", gap: 8, overflow: "hidden" },
  group: { alignItems: "center", flexDirection: "row", gap: 4 },
  icon: { height: iconSize, width: iconSize },
  leadingTitle: { justifyContent: "flex-start" },
  shrink: { flexShrink: 1 },
  subtitle: { flexShrink: 2 },
  title: { alignItems: "baseline", flex: 1, flexDirection: "row", gap: 8, justifyContent: "center", minWidth: 0 },
});
