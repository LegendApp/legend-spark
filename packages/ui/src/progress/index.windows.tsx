import type { Availability } from "@legendapp/spark-desktop-app/src/contracts";
import { ProgressBar, Spinner } from "@legendapp/spark-windows-shell";
import { View } from "react-native";

import { useControl } from "../control";
import type { ProgressIndicatorProps } from "./index";
import { validateProgress } from "./validation";

export type * from "./index";
export const getProgressIndicatorAvailability = (): Availability => ({ available: true });

const spinnerSizes = { regular: 32, small: 16, mini: 12 };
/** WinUI's ProgressBar, which has one height, or its ProgressRing. */
export function ProgressIndicator({ accessibilityLabel, onError, ref, size = "regular", style, testID, value, variant = "bar", ...props }: ProgressIndicatorProps) {
  validateProgress({ size, value, variant });
  const control = useControl({ onError, ref });
  const spinnerSize = spinnerSizes[size];
  return (
    <View {...props} ref={control.ref} style={[variant === "spinner" && { height: spinnerSize, width: spinnerSize }, style]}>
      {variant === "spinner" ? <Spinner accessibilityLabel={accessibilityLabel} size={spinnerSize} testID={testID} value={value} /> : <ProgressBar accessibilityLabel={accessibilityLabel} testID={testID} value={value} />}
    </View>
  );
}
