import { useRef, useState } from "react";
import type { TextProps } from "react-native";
import { boxStyle } from "./boxStyle";
import { windowsFont } from "./windowsFont";

/** Windows draws no shadow behind text, so this only tells the native view that its text changed. */
const redrawn = { textShadowRadius: 1 };

/** Text keeps the line breaks, and the place in its line, that it was first drawn with. This draws it again when its width changes. */
export function useTextLayout(style: TextProps["style"], onLayout: TextProps["onLayout"], nested: boolean) {
  const [again, setAgain] = useState(false);
  const drawnWidth = useRef<number>(undefined);
  const parts = nested ? undefined : boxStyle(style);
  const layout: TextProps["onLayout"] = (event) => {
    const previous = drawnWidth.current, { width } = event.nativeEvent.layout;
    drawnWidth.current = width;
    if (previous !== undefined && previous !== width) setAgain(value => !value);
    if (!parts) onLayout?.(event);
  };
  const text = parts ? [{ flexShrink: 1 }, parts.text] : style;
  return {
    box: parts?.box,
    style: nested ? windowsFont(style, true) : [windowsFont(text), again && redrawn],
    onLayout: nested ? onLayout : layout,
  };
}
