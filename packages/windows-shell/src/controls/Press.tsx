import { type ReactNode, type Ref, useState } from "react";
import { type GestureResponderEvent, type NativeSyntheticEvent, Pressable, type PressableProps, type StyleProp, type View, type ViewStyle } from "react-native";

export interface PressState { hovered: boolean; pressed: boolean }
/** React Native's types leave the Windows key events out. */
type KeyDownEvent = NativeSyntheticEvent<{ key: string }>;
export interface PressProps extends Omit<PressableProps, "children" | "style" | "ref"> {
  children?: ReactNode | ((state: PressState) => ReactNode);
  style?: StyleProp<ViewStyle> | ((state: PressState) => StyleProp<ViewStyle>);
  /** A right-click, or the Menu key or Shift+F10, whose event is placed at the bottom left of the control. */
  onContextMenu?: (event: GestureResponderEvent) => void;
  onKeyDown?: (event: KeyDownEvent) => void;
  tooltip?: string;
  ref?: Ref<View>;
}

const rightButton = 2;
/** A pressable that knows about the pointer. Windows draws its focus rectangle around it for keyboard users. */
export function Press({ children, disabled, onContextMenu, onKeyDown, style, tooltip, ...props }: PressProps) {
  const [hovered, setHovered] = useState(false);
  // React Native Windows leaves the tooltip open over what the press opened, and shows it again while the control has the keyboard.
  // It comes back with the pointer only: a dialog takes the focus and the pointer away while the tooltip is still due.
  const [used, setUsed] = useState(false);
  const resolve = <Value,>(value: Value | ((state: PressState) => Value), pressed: boolean) =>
    (typeof value === "function" ? (value as (state: PressState) => Value)({ hovered: hovered && !disabled, pressed: pressed && !disabled }) : value);
  const keyDown = (event: KeyDownEvent) => {
    onKeyDown?.(event);
    const { nativeEvent } = event;
    if (disabled || !onContextMenu || nativeEvent.key !== "ContextMenu") return;
    event.stopPropagation();
    event.currentTarget.measureInWindow((x, y, _width, height) => {
      onContextMenu({ ...event, nativeEvent: { ...nativeEvent, locationX: 0, locationY: height, pageX: x, pageY: y + height } } as unknown as GestureResponderEvent);
    });
  };
  return (
    <Pressable
      focusable={!disabled}
      {...props}
      // Never undefined after a text: React Native Windows would free its tracker while the view still calls it, and crash. Empty shows none.
      {...{ onKeyDown: keyDown, tooltip: used && tooltip ? "" : tooltip }}
      disabled={disabled}
      onHoverIn={(event) => { setHovered(true); setUsed(false); props.onHoverIn?.(event); }}
      onHoverOut={(event) => { setHovered(false); props.onHoverOut?.(event); }}
      onPressIn={(event) => { setUsed(true); props.onPressIn?.(event); }}
      // A press is the primary button only. `core/mouse` tells which button a touch is.
      onTouchEnd={(event) => {
        props.onTouchEnd?.(event);
        if (!disabled && (event.nativeEvent as { button?: number }).button === rightButton) { setHovered(false); setUsed(true); onContextMenu?.(event); }
      }}
      style={({ pressed }) => resolve(style, pressed)}
    >
      {({ pressed }) => resolve(children, pressed) as ReactNode}
    </Pressable>
  );
}
