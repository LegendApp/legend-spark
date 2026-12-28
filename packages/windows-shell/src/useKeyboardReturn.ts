import { useEffect, useRef } from "react";
import type { FocusEvent, View } from "react-native";

import { type Layers, useLayers } from "./layers";

const viewOf = (event: FocusEvent) => event.target as unknown as View;

/** On what surrounds all of a window's content. */
export const watchFocus = (layers: Layers) => ({ onFocusCapture: (event: FocusEvent) => {
  layers.before = layers.focused;
  layers.focused = viewOf(event);
} });

/**
 * For what opens over a window and takes the keyboard. When it closes, the control that had the keyboard before gets it back,
 * unless the app has given it to another by then.
 */
export function useKeyboardReturn() {
  const layers = useLayers();
  const own = useRef<{ before?: View; focused: View }>(undefined);
  useEffect(() => () => { if (own.current && layers?.focused === own.current.focused) own.current.before?.focus(); }, [layers]);
  // The button that opened this may get the keyboard only after this is there, so what had it is known no sooner.
  return { onFocusCapture: (event: FocusEvent) => { own.current = { before: own.current ? own.current.before : layers?.before, focused: viewOf(event) }; } };
}
