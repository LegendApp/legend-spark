import RawEventEmitter from "@legendapp/spark/react-native-windows/Libraries/Core/RawEventEmitter";

import { getPressedModifiers } from "../native/shell";

type Mouse = { altKey: boolean; button: number; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean };
type Touch = Partial<Mouse> & { timestamp?: number };
type NativeEvent = Touch & { changedTouches?: Touch[]; touches?: Touch[] };

let button = 0;
/** For the root of each window. React Native only sends the event where something listens to it, and does not count the capture prop. */
export const watchPointer = {
  onPointerDown: () => {},
  onPointerDownCapture: ({ nativeEvent }: { nativeEvent: { button?: number } }) => { button = Math.max(0, nativeEvent.button ?? 0); },
};

/**
 * React Native for Windows leaves the mouse button and the modifier keys out of touch events, so every button would
 * press. This adds them before React handles the event. `metaKey` is the Windows key.
 * React Native starts a press with `touches` and ends it with `changedTouches`, so both must name the same button.
 */
export function describeTouches() {
  const describe = ({ nativeEvent }: { nativeEvent: NativeEvent }) => {
    const { alt, control, meta, shift } = getPressedModifiers();
    const mouse: Mouse = { altKey: alt, button, ctrlKey: control, metaKey: meta, shiftKey: shift };
    for (const target of [nativeEvent, ...nativeEvent.touches ?? [], ...nativeEvent.changedTouches ?? []]) Object.assign(target, mouse);
  };
  RawEventEmitter.addListener("topTouchStart", describe);
  RawEventEmitter.addListener("topTouchEnd", describe);
  // Their time is a 32-bit float there, which changes every two minutes. PanResponder ignores moves without a new time.
  const time = ({ nativeEvent }: { nativeEvent: NativeEvent }) => {
    const timestamp = performance.now();
    for (const target of [nativeEvent, ...nativeEvent.touches ?? [], ...nativeEvent.changedTouches ?? []]) target.timestamp = timestamp;
  };
  for (const name of ["topTouchStart", "topTouchMove", "topTouchEnd", "topTouchCancel"]) RawEventEmitter.addListener(name, time);
}
