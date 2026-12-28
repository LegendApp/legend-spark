import { Dialog, Icon, Press, Slider, Spinner, presentDialog, useWindowsColors, useWindowsTheme, windowsRadius, windowsType } from "@legendapp/spark/ui/windows";
import { useState } from "react";
import { Text, View } from "react-native";
import { Button } from "../../Controls";
import { Panel, Status } from "../../Panel";

const symbols = ["folder", "gearshape", "magnifyingglass", "trash"];

/** The pieces of `/ui/windows` for controls of your own, in WinUI's colors. */
export function WindowsControls() {
  const colors = useWindowsColors();
  const { dark, highContrast } = useWindowsTheme();
  const [volume, setVolume] = useState(0.4);
  const [chosen, setChosen] = useState("folder");
  const [answer, setAnswer] = useState("(none)");
  const ask = async () => setAnswer(await presentDialog("main", "cancel", close => (
    <Dialog title="Delete the project?" onCancel={() => close("cancel")} buttons={[
      { label: "Delete", accent: true, onPress: () => close("delete") },
      { label: "Cancel", onPress: () => close("cancel") },
    ]}>
      <Text style={[windowsType.body, { color: colors.text }]}>Its files stay in the Recycle Bin.</Text>
    </Dialog>
  )));
  return <Panel title="Windows controls">
    <Status testID="native-controls-windows-status">{`Theme: ${highContrast ? "contrast" : dark ? "dark" : "light"} · Volume: ${Math.round(volume * 100)}% · Icon: ${chosen} · Answer: ${answer}`}</Status>
    <Slider accessibilityLabel="Volume" testID="native-controls-windows-slider" value={volume} onValueChange={setVolume} style={{ width: 240 }} />
    <View className="flex-row gap-2">
      {symbols.map(name => <Press key={name} accessibilityLabel={name} accessibilityRole="button" accessibilityState={{ selected: name === chosen }} testID={`native-controls-windows-press-${name}`} tooltip={name} onPress={() => setChosen(name)}
        style={({ hovered, pressed }) => ({ alignItems: "center", backgroundColor: pressed ? colors.subtlePressed : hovered || name === chosen ? colors.subtleHover : "transparent", borderRadius: windowsRadius.control, height: 36, justifyContent: "center", width: 40 })}>
        <Icon name={name} color={colors.text} size={16} />
      </Press>)}
      <Spinner size={24} />
    </View>
    <Button testID="native-controls-windows-dialog" onPress={() => void ask()}>Open a dialog</Button>
  </Panel>;
}
