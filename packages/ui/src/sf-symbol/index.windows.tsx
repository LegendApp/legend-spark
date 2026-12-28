import type { Availability } from "@legendapp/spark-desktop-app/src/contracts";
import { Icon } from "@legendapp/spark-windows-shell";
import { View } from "react-native";

import { useControl } from "../control";
import { useIconError } from "../windows/useIconError";
import type { SFSymbolProps, SFSymbolScale } from "./index";
import { validateSymbol } from "./validation";

export type * from "./index";
export const getSFSymbolAvailability = (): Availability => ({ available: true });

const scales: Record<SFSymbolScale, number> = { small: 0.8, medium: 1, large: 1.25 };
/** The Segoe Fluent icon that means the same as the SF Symbol. */
export function SFSymbol({ color, name, onError, ref, scale = "medium", size = 24, style, yOffset = 0, ...props }: SFSymbolProps) {
  validateSymbol({ name, scale, size, yOffset });
  const control = useControl({ onError, ref });
  useIconError(name, control.error);
  return (
    <View {...props} ref={control.ref} style={[{ alignItems: "center", height: size, justifyContent: "center", width: size }, style]}>
      <View style={yOffset ? { transform: [{ translateY: yOffset }] } : undefined}><Icon color={color} name={name} size={Math.round(size * scales[scale])} /></View>
    </View>
  );
}
