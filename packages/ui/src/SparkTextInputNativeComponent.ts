import type { HostComponent, ViewProps } from "react-native";
import type { DirectEventHandler, WithDefault, Int32 } from "react-native/Libraries/Types/CodegenTypes";
import codegenNativeCommands from "react-native/Libraries/Utilities/codegenNativeCommands";
import codegenNativeComponent from "react-native/Libraries/Utilities/codegenNativeComponent";
export interface NativeProps extends ViewProps {
  onUnavailable?: DirectEventHandler<Readonly<{ message: string }>>;
  defaultText?: string;
  text?: string;
  controlled?: WithDefault<boolean, false>;
  disabled?: WithDefault<boolean, false>;
  placeholder?: string;
  multiline?: WithDefault<boolean, false>;
  eventCount?: Int32;
  handlesSubmit?: WithDefault<boolean, false>;
  showFocusRing?: WithDefault<boolean, true>;
  onInputFocus?: DirectEventHandler<Readonly<{}>>;
  onInputBlur?: DirectEventHandler<Readonly<{}>>;
  onSparkTextInputSubmit?: DirectEventHandler<Readonly<{}>>;
  onTextChange?: DirectEventHandler<Readonly<{ text: string; eventCount: Int32 }>>;
}
type NativeComponentType = HostComponent<NativeProps>;
export interface NativeCommands {
  focus: (viewRef: React.ElementRef<NativeComponentType>) => void;
  blur: (viewRef: React.ElementRef<NativeComponentType>) => void;
}
export const Commands = codegenNativeCommands<NativeCommands>({ supportedCommands: ["focus", "blur"] });
export default codegenNativeComponent<NativeProps>("SparkTextInput") as NativeComponentType;
