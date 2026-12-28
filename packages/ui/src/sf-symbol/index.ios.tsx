import { PlatformColor, View } from "react-native";
import { SparkError, type Availability } from "@legendapp/spark-desktop-app/src/contracts";
import { useControl } from "../control";
import { finite, identifier } from "../specialized";
import type { SFSymbolProps } from "./index";
export type * from "./index";
type Symbols = typeof import("expo-symbols");
let symbols: Symbols | undefined;
try { symbols = require("expo-symbols"); } catch { /* Reported by getSFSymbolAvailability. */ }
export function getSFSymbolAvailability(): Availability { return symbols ? { available: true } : { available: false, reason: "missing-module" }; }
/** Requires expo-symbols on iOS. It draws nothing for a name this version of iOS does not have, without calling onError. */
export function SFSymbol({ name, color, scale = "medium", size = 24, yOffset = 0, ref, onError, style, ...props }: SFSymbolProps) {
  identifier(name, "symbol name"); finite(size, "symbol size", 1); finite(yOffset, "symbol offset", -Infinity);
  if (!["small", "medium", "large"].includes(scale)) throw new SparkError("E_INVALID_ARGUMENT", "Invalid symbol scale");
  const control = useControl({ ref, onError }, getSFSymbolAvailability());
  const SymbolView = symbols?.SymbolView;
  return <View {...props} ref={control.ref} style={[{ height: size, width: size }, style]}>
    {SymbolView && <SymbolView name={name as never} scale={scale} size={size} tintColor={color ?? PlatformColor("label")} pointerEvents="none" accessibilityElementsHidden
      style={{ height: size, width: size, transform: [{ translateY: yOffset }] }} />}
  </View>;
}
