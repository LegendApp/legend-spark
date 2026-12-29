// React Native Windows' own files, by the name that Spark's Metro configuration gives them.
declare module "@legendapp/spark/react-native-windows/Libraries/Core/RawEventEmitter" {
  interface RawEvent { eventName: string; nativeEvent: any }
  const RawEventEmitter: { addListener(name: string, listener: (event: RawEvent) => void): { remove(): void }; emit(name: string, event: object): void };
  export default RawEventEmitter;
}
declare module "@legendapp/spark/react-native-windows/Libraries/Utilities/SceneTracker" {
  const SceneTracker: { getActiveScene(): { name: string } };
  export default SceneTracker;
}
declare module "@legendapp/spark/react-native-windows/Libraries/Components/TextInput/WindowsTextInputNativeComponent" {
  type View = import("react-native").HostComponent<object>;
  export interface TextEvent { nativeEvent: { eventCount: number; text: string } }
  type Handler = (event: TextEvent) => void;
  interface Props { mostRecentEventCount: number; multiline?: boolean; onBlur?: (event: import("react-native").BlurEvent) => void; onFocus?: (event: import("react-native").FocusEvent) => void; onChange?: Handler; onEndEditing?: Handler; onSubmitEditing?: Handler; ref?: import("react").Ref<import("react").ComponentRef<View>>; text?: string; value?: string | null }
  const WindowsTextInput: import("react").FunctionComponent<Props>;
  export default WindowsTextInput;
  export const Commands: { setTextAndSelection(view: import("react").ComponentRef<View>, eventCount: number, text: string, start: number, end: number): void };
}
declare module "@legendapp/spark/react-native-windows/Libraries/Utilities/useMergeRefs" {
  export default function useMergeRefs<Instance>(...refs: (import("react").Ref<Instance> | undefined)[]): import("react").RefCallback<Instance>;
}
