import { type Ref, useContext, useRef, useState } from "react";
import { type LayoutChangeEvent, StyleSheet, type TextProps, View } from "react-native";
import NativeText from "@legendapp/spark/react-native-windows/Libraries/Text/Text";
import TextAncestorContext from "@legendapp/spark/react-native-windows/Libraries/Text/TextAncestorContext";

import { boxStyle } from "./boxStyle";
import { windowsFont } from "./windowsFont";

/** Windows draws no shadow behind text, so this only tells the native view that its text changed. */
const redrawn = { textShadowRadius: 1 };

/** Text keeps the line breaks, and the place in its line, that it was first drawn with. This draws it again when its width changes. */
function RootText({ children, onLayout, style, ...props }: TextProps) {
  const [again, setAgain] = useState(false);
  const drawnWidth = useRef<number>(undefined);
  const layout = (event: LayoutChangeEvent) => {
    const previous = drawnWidth.current, { width } = event.nativeEvent.layout;
    drawnWidth.current = width;
    if (previous !== undefined && previous !== width) setAgain(!again);
    onLayout?.(event);
  };
  return <NativeText {...props} onLayout={layout} style={[windowsFont(style, false), again && redrawn]}>{children}</NativeText>;
}

/** Windows draws text at half its padding on a 200% display, so a view around the text has the padding instead. */
function PaddedText({ onLayout, ref, style, ...props }: TextProps & { ref?: Ref<View> }) {
  const parts = boxStyle(style);
  if (!parts) return <RootText {...props} onLayout={onLayout} {...{ ref }} style={style} />;
  return <View onLayout={onLayout} ref={ref} style={parts.box}><RootText {...props} style={[styles.inBox, parts.text]} /></View>;
}

/** Metro puts this in place of React Native's `Text`, whose font without a name is still the one of Windows 10. */
export default function Text(props: TextProps) {
  return useContext(TextAncestorContext) ? <NativeText {...props} style={windowsFont(props.style, true)} /> : <PaddedText {...props} />;
}

const styles = StyleSheet.create({ inBox: { flexShrink: 1 } });
