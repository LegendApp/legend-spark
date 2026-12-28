import { Alert, type AlertButton } from "react-native";
import type { Spec } from "./NativeDesktopMessageDialog";

interface AlertRequest {
  title: string;
  message?: string;
  buttons: string[];
  defaultButton: number;
  cancelButton?: number;
  destructiveButtons?: number[];
  input?: { placeholder?: string; defaultValue: string; secure: boolean };
}

/** The desktop bridge's contract over UIKit alerts. An alert covers the app, so its owner window and kind have no effect. */
const dialog: Pick<Spec, "call"> = {
  call: (_method, args) => new Promise(resolve => {
    const { title, message, buttons, defaultButton, cancelButton, destructiveButtons, input } = JSON.parse(args) as AlertRequest;
    const choices = buttons.map((text, button): AlertButton => ({
      text, isPreferred: button === defaultButton,
      style: button === cancelButton ? "cancel" : destructiveButtons?.includes(button) ? "destructive" : "default",
      onPress: (value?: string) => resolve(JSON.stringify({ button, checked: false, ...(input && { value: value ?? "" }) })),
    }));
    if (!input) Alert.alert(title, message, choices);
    // UIKit's prompt has no placeholder, so it takes the message's place when there is none.
    else Alert.prompt(title, message || input.placeholder, choices.reverse(), input.secure ? "secure-text" : "plain-text", input.defaultValue);
  }),
};
export default dialog as Spec;
