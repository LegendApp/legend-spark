import SceneTracker from "@legendapp/spark/react-native-windows/Libraries/Utilities/SceneTracker";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { AppRegistry, StyleSheet, View, type WrapperComponentProvider } from "react-native";

import { nameKeys } from "./core/keyNames";
import { describeTouches, watchPointer } from "./core/mouse";
import { useWindowChrome, windowBackground } from "./frame/chrome";
import { TitleBar } from "./frame/TitleBar";
import { Layers, LayersContext, useLayers, useShownLayers } from "./layers";
import { getShellAvailability } from "./native/shell";
import ThemeView from "./native/SparkWindowThemeViewNativeComponent";
import { platformColors, useShellWindowId, useWindowAppearance, useWindowsTheme, WindowAppearanceContext, WindowIdContext } from "./theme";
import { watchFocus } from "./useKeyboardReturn";

/**
 * What all of a window's content is in. It gives the content the window's colors, draws the title bar of a window with `windows`
 * options above it and popovers, sheets and dialogs over it, and adds the mouse button and the names of keys to React Native's events. One inside another takes over what is drawn over its own content.
 */
export function WindowSurface({ children, windowId }: { children: ReactNode; windowId: string }) {
  const appearance = useWindowAppearance(windowId);
  const outerId = useShellWindowId(), outer = useLayers();
  // Each window needs the native view that hands down its colors once.
  const themed = outer !== undefined && outerId === windowId;
  return (
    <WindowIdContext.Provider value={windowId}>
      <WindowAppearanceContext.Provider value={appearance}><Surface themed={themed} windowId={windowId}>{children}</Surface></WindowAppearanceContext.Provider>
    </WindowIdContext.Provider>
  );
}
function Surface({ children, themed, windowId }: { children: ReactNode; themed: boolean; windowId: string }) {
  const theme = useWindowsTheme();
  const { colors, dark } = theme;
  const native = getShellAvailability().available;
  // Without the native module the window keeps the system's title bar.
  const chrome = useWindowChrome(windowId), framed = !themed && native ? chrome : undefined;
  const [layers] = useState(() => new Layers());
  const shown = useShownLayers(layers);
  useEffect(() => layers.mount(windowId), [layers, windowId]);
  const platform = useMemo(() => JSON.stringify(platformColors(colors)), [colors]);
  /** Keeps Narrator out of what is under a dialog. The view must stay, or its content would be made anew. */
  const behind = (index: number) => ({ collapsable: false, importantForAccessibility: shown.slice(index).some(({ modal }) => modal) ? "no-hide-descendants" : "auto" } as const);
  const content = (
    <LayersContext.Provider value={layers}>
      <View {...watchPointer} {...watchFocus(layers)} style={[styles.fill, framed && { backgroundColor: windowBackground(theme, framed) }]}>
        <View {...behind(0)} style={styles.fill}>
          {framed ? <TitleBar chrome={framed} windowId={windowId} /> : null}
          <View style={styles.content}>{children}</View>
        </View>
        {shown.map(({ key, node }, index) => <View {...behind(index + 1)} key={key} pointerEvents="box-none" style={StyleSheet.absoluteFill}>{node}</View>)}
      </View>
    </LayersContext.Provider>
  );
  return themed || !native ? content : <ThemeView colors={platform} dark={dark} style={styles.fill} windowId={windowId}>{content}</ThemeView>;
}

describeTouches();
nameKeys();
/** The prop that tells a root which window it fills. `openWindow` adds it to the app's own. */
export const windowIdProp = "sparkWindowId";
interface RootProps { [windowIdProp]?: string }
const RootSurface = ({ children, initialProps }: { children?: ReactNode; initialProps?: RootProps }) => <WindowSurface windowId={initialProps?.[windowIdProp] ?? "main"}>{children}</WindowSurface>;
// Every window gets a surface, also without a `WindowProvider`. The host makes the main window itself, under this name.
AppRegistry.setWrapperComponentProvider(((root: { initialProps?: RootProps }) => (root.initialProps?.[windowIdProp] || SceneTracker.getActiveScene().name === "main" ? RootSurface : undefined)) as WrapperComponentProvider);

const styles = StyleSheet.create({ content: { flex: 1, overflow: "hidden" }, fill: { flex: 1 } });
