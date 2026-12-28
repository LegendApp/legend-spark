import { Checkbox, Dialog, Icon, TextBox, handlesKeys, useWindowsTheme, windowsType } from "@legendapp/spark-windows-shell";
import { useEffect, useRef, useState } from "react";
import { Image, StyleSheet, Text, type TextInput, View } from "react-native";

const kinds = { error: { color: "critical", icon: 0xea39 }, info: undefined, warning: { color: "caution", icon: 0xe7ba } } as const;
export interface MessageProps {
  title: string;
  message?: string;
  kind?: keyof typeof kinds;
  buttons: string[];
  defaultButton: number;
  cancelButton?: number;
  checkbox?: { label: string; checked?: boolean };
  /** -1 when no button was chosen. */
  onClose: (button: number, checked: boolean) => void;
}
export function MessageDialog({ buttons, cancelButton, checkbox, defaultButton, kind = "info", message, onClose, title }: MessageProps) {
  const { colors } = useWindowsTheme();
  const [checked, setChecked] = useState(checkbox?.checked ?? false);
  const mark = kinds[kind];
  const choices = buttons.map((label, button) => ({ accent: button === defaultButton, label, onPress: () => onClose(button, checked) }));
  // Windows ends with the button that cancels.
  if (cancelButton !== undefined) choices.push(...choices.splice(cancelButton, 1));
  return (
    <Dialog accessibilityLabel={title} buttons={choices} onCancel={() => onClose(cancelButton ?? -1, checked)} width={buttons.length > 2 ? 548 : undefined}>
      <View style={styles.heading}>
        {mark ? <Icon color={colors[mark.color]} name={mark.icon} size={20} /> : null}
        <Text accessibilityRole="header" style={[windowsType.subtitle, styles.title, { color: colors.text }]}>{title}</Text>
      </View>
      {message ? <Text style={[windowsType.body, { color: colors.text }]}>{message}</Text> : null}
      {checkbox ? (
        <View {...handlesKeys(["Enter"], () => onClose(defaultButton, checked))}>
          <Checkbox label={checkbox.label} onValueChange={setChecked} value={checked} />
        </View>
      ) : null}
    </Dialog>
  );
}

export interface PromptProps {
  title: string;
  message?: string;
  /** The one that confirms, then the one that cancels. */
  buttons: string[];
  input: { placeholder?: string; defaultValue: string; secure: boolean };
  onClose: (button: number, value: string) => void;
}
export function PromptDialog({ buttons: [confirm, cancel], input, message, onClose, title }: PromptProps) {
  const { colors } = useWindowsTheme();
  const [value, setValue] = useState(input.defaultValue);
  const field = useRef<TextInput>(null);
  // After the dialog has taken the keyboard for its first button.
  useEffect(() => { const timer = setTimeout(() => field.current?.focus(), 0); return () => clearTimeout(timer); }, []);
  const close = (button: number) => onClose(button, value);
  return (
    <Dialog buttons={[{ accent: true, label: confirm, onPress: () => close(0) }, { label: cancel, onPress: () => close(1) }]} onCancel={() => close(1)} title={title}>
      {message ? <Text style={[windowsType.body, { color: colors.text }]}>{message}</Text> : null}
      <TextBox accessibilityLabel={title} onChangeText={setValue} onSubmitEditing={() => close(0)} placeholder={input.placeholder} ref={field} secureTextEntry={input.secure} selectTextOnFocus style={styles.field} value={value} />
    </Dialog>
  );
}

export interface AboutProps { name: string; version: string; build?: string; credits?: string; copyright?: string; /** An image URI. */ icon?: string; onClose: () => void }
export function AboutDialog({ build, copyright, credits, icon, name, onClose, version }: AboutProps) {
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

const styles = StyleSheet.create({
  about: { alignItems: "center", gap: 8 },
  centered: { textAlign: "center" },
  field: { width: "100%" },
  heading: { alignItems: "center", flexDirection: "row", gap: 12 },
  icon: { height: 64, width: 64 },
  title: { flexShrink: 1 },
});
