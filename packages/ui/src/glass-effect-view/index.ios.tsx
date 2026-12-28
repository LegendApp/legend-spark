import { View } from "react-native";
import { SparkError, type Availability } from "@legendapp/spark-desktop-app/src/contracts";
import { useControl } from "../control";
import type { GlassViewProps } from "./index";
export type * from "./index";
type Glass = typeof import("expo-glass-effect");
let glass: Glass | undefined;
try { glass = require("expo-glass-effect"); } catch { /* Reported by getGlassAvailability. */ }
export function getGlassAvailability(): Availability {
  if (!glass) return { available: false, reason: "missing-module" };
  return glass.isLiquidGlassAvailable() && glass.isGlassEffectAPIAvailable() ? { available: true } : { available: false, reason: "host-restriction" };
}
/** Requires expo-glass-effect on iOS. Before iOS 26 the children keep their place without an effect. */
export function GlassView({ glassStyle = "regular", tintColor, ref, onError, ...props }: GlassViewProps) {
  if (glassStyle !== "regular" && glassStyle !== "clear") throw new SparkError("E_INVALID_ARGUMENT", "Invalid glass style");
  const control = useControl({ ref, onError }, getGlassAvailability());
  if (control.failed || !glass) return <View {...props} ref={control.ref} />;
  return <glass.GlassView {...props} ref={control.ref as never} glassEffectStyle={glassStyle} tintColor={tintColor as string | undefined} />;
}
