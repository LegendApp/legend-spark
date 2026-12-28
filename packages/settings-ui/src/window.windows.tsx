import { Sidebar } from "@legendapp/spark-ui/src/sidebar";
import { useWindowChrome, useWindowsTheme, windowsRadius, windowsType } from "@legendapp/spark-windows-shell";
import { useMemo } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { childPages, useSettingsSelection, useSettingsWindow, type SettingsWindowProps } from "./pages";

/** One page at a time, chosen on the left, as in Windows Settings. The window keeps its own title. */
export function SettingsWindow<PageId extends string = string>(props: SettingsWindowProps<PageId>) {
  const { appearance = "system", children, onError, windowId } = props;
  const { colors } = useWindowsTheme();
  const pages = useMemo(() => childPages<PageId>(children), [children]);
  const { requestSelection, selected } = useSettingsSelection(props, pages);
  const { report, show } = useSettingsWindow(windowId, undefined, appearance, onError);
  // A window with Spark's title bar has a background already, which can be Mica.
  const backgroundColor = useWindowChrome(windowId) ? undefined : colors.window;
  const { heading, title, children: page } = pages.find(({ id }) => id === selected)!;
  return (
    <View onLayout={({ nativeEvent: { layout } }) => { if (layout.width > 0 && layout.height > 0) show(); }} style={[styles.window, { backgroundColor }]}>
      <Sidebar
        accessibilityLabel="Settings pages"
        defaultRowHeight={36}
        items={pages.map(({ icon, id, title }) => ({ id, label: title, symbol: icon, symbolSize: 16 }))}
        onError={report}
        onSelectionChange={({ id }) => { if (id !== null && id !== selected) requestSelection(id as PageId); }}
        selectedId={selected}
        style={styles.navigation}
      />
      <View style={[styles.content, { backgroundColor: colors.layer, borderColor: colors.divider }]}>
        <ScrollView contentContainerStyle={styles.page} key={selected} style={styles.fill}>
          {heading === false ? null : <Text accessibilityRole="header" style={[windowsType.title, { color: colors.text }]}>{heading ?? title}</Text>}
          {page}
        </ScrollView>
      </View>
    </View>
  );
}
export { SettingsWindow as VirtualizedSettingsWindow };

const styles = StyleSheet.create({
  content: { borderLeftWidth: 1, borderTopLeftRadius: windowsRadius.overlay, borderTopWidth: 1, flex: 1, overflow: "hidden" },
  fill: { flex: 1 },
  navigation: { flex: 0, width: 240 },
  page: { alignSelf: "center", gap: 24, maxWidth: 1000, padding: 24, width: "100%" },
  window: { flex: 1, flexDirection: "row" },
});
