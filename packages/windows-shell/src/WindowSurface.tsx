import SceneTracker from "@legendapp/spark/react-native-windows/Libraries/Utilities/SceneTracker";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { AppRegistry, StyleSheet, View, type WrapperComponentProvider } from "react-native";

import { nameKeys } from "./core/keyNames";
import { describeTouches, watchPointer } from "./core/mouse";
import { Layers, LayersContext, useLayers, useShownLayers } from "./layers";
import { getShellAvailability } from "./native/shell";
import ThemeView from "./native/SparkWindowThemeViewNativeComponent";
import { platformColors, useShellWindowId, useWindowAppearance, useWindowsTheme, WindowAppearanceContext, WindowIdContext } from "./theme";
import { watchFocus } from "./useKeyboardReturn";

/**
 * What all of a window's content is in. It gives the content the window's colors, draws popovers, sheets and dialogs over it,
 * and adds the mouse button and the names of keys to React Native's events. One inside another takes over what is drawn over its own content.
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
  const { colors, dark } = useWindowsTheme();
  const [layers] = useState(() => new Layers());
  const shown = useShownLayers(layers);
  useEffect(() => layers.mount(windowId), [layers, windowId]);
  const platform = useMemo(() => JSON.stringify(platformColors(colors)), [colors]);
  /** Keeps Narrator out of what is under a dialog. The view must stay, or its content would be made anew. */
  const behind = (index: number) => ({ collapsable: false, importantForAccessibility: shown.slice(index).some(({ modal }) => modal) ? "no-hide-descendants" : "auto" } as const);
  const content = (
    <LayersContext.Provider value={layers}>
      <View {...watchPointer} {...watchFocus(layers)} style={styles.fill}>
        <View {...behind(0)} style={styles.fill}>{children}</View>
        {shown.map(({ key, node }, index) => <View {...behind(index + 1)} key={key} pointerEvents="box-none" style={StyleSheet.absoluteFill}>{node}</View>)}
      </View>
    </LayersContext.Provider>
  );
  return themed || !getShellAvailability().available ? content : <ThemeView colors={platform} dark={dark} style={styles.fill} windowId={windowId}>{content}</ThemeView>;
}

describeTouches();
nameKeys();
const MainSurface = ({ children }: { children?: ReactNode }) => <WindowSurface windowId="main">{children}</WindowSurface>;
// The host makes the main window itself, so nothing else would put a surface around its content. Other windows have a `WindowProvider`.
AppRegistry.setWrapperComponentProvider((() => (SceneTracker.getActiveScene().name === "main" ? MainSurface : undefined)) as WrapperComponentProvider);

const styles = StyleSheet.create({ fill: { flex: 1 } });
