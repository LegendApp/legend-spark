import { getAppContext } from "@legendapp/spark-desktop-app/src/api";
import { SparkError } from "@legendapp/spark-desktop-app/src/contracts";
import { Image, StyleSheet, Text, View } from "react-native";

import { windowsType } from "./core/theme";
import { Dialog, findDialogWindow, presentDialog } from "./Dialog";
import { getAppIcon } from "./native/shell";
import { useWindowsTheme } from "./theme";

export interface AboutOptions { name?: string; version?: string; build?: string; credits?: string; copyright?: string; /** An image URI. Defaults to the app's icon. */ icon?: string }
interface AboutProps extends AboutOptions { onClose: () => void }

function AboutDialog({ build, copyright, credits, icon, name, onClose, version }: AboutProps) {
  const { colors } = useWindowsTheme();
  return (
    <Dialog accessibilityLabel={name} buttons={[{ accent: true, label: "Close", onPress: onClose }]} onCancel={onClose} width={360}>
      <View style={styles.about}>
        {icon ? <Image accessible={false} source={{ uri: icon }} style={styles.icon} /> : null}
        <Text accessibilityRole="header" style={[windowsType.subtitle, styles.centered, { color: colors.text }]}>{name}</Text>
        <Text style={[windowsType.body, { color: colors.textSecondary }]}>{`Version ${version}${build ? ` (${build})` : ""}`}</Text>
        {credits ? <Text style={[windowsType.body, styles.centered, { color: colors.text }]}>{credits}</Text> : null}
        {copyright ? <Text style={[windowsType.caption, styles.centered, { color: colors.textSecondary }]}>{copyright}</Text> : null}
      </View>
    </Dialog>
  );
}

let closeAbout: (() => void) | undefined;
/** Shows the About panel, in the front window without an ID. It is there when this resolves, and another one takes its place. */
export async function showAbout({ icon: wanted, ...options }: AboutOptions, wantedWindow?: string): Promise<void> {
  const [app, icon] = await Promise.all([getAppContext(), wanted ?? getAppIcon(128)]);
  const windowId = findDialogWindow(wantedWindow);
  if (!windowId) throw new SparkError("E_NOT_FOUND", "There is no window to show the dialog in");
  closeAbout?.();
  void presentDialog(windowId, undefined, (close) => {
    closeAbout = () => { closeAbout = undefined; close(undefined); };
    return <AboutDialog name={app.name} version={app.version} {...options} icon={icon} onClose={closeAbout} />;
  });
}

const styles = StyleSheet.create({
  about: { alignItems: "center", gap: 8 },
  centered: { textAlign: "center" },
  icon: { height: 64, width: 64 },
});
