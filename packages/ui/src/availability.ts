import { Platform, UIManager } from "react-native";
import { SparkError, type Availability } from "@legendapp/spark-desktop-app/src/contracts";
import { controlKinds, unsupportedPlatform } from "./control";
import type { ControlKind } from "./types";
export function getControlAvailability(control: ControlKind): Availability {
  if (!controlKinds.includes(control)) throw new SparkError("E_INVALID_ARGUMENT", "Unknown control kind");
  if (Platform.OS !== "macos") return unsupportedPlatform;
  if (control === "switch") return { available: true };
  const names = { button: "SparkButton", "text-input": "SparkTextInput", select: "NativeSelect", "segmented-control": "NativeSegmentedControl", checkbox: "SparkButton", "radio-group": "SparkRadioGroup" };
  return UIManager.hasViewManagerConfig(names[control]) ? { available: true } : { available: false, reason: "missing-module" };
}
