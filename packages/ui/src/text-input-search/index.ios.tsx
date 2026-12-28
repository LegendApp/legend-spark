import { SparkError, type Availability } from "@legendapp/spark-desktop-app/src/contracts";
import { TextInput } from "../mobile-input";
import { appearance } from "../specialized";
import type { TextInputProps } from "../types";
import type { TextInputSearchProps } from "./index";
export type * from "./index";
export function getSearchAvailability(): Availability { return { available: true }; }
/** React Native's text input with a search key on iOS. It follows the app's appearance. */
export function TextInputSearch({ appearance: theme = "system", placeholder = "", ...props }: TextInputSearchProps) {
  appearance(theme);
  if (typeof placeholder !== "string") throw new SparkError("E_INVALID_ARGUMENT", "Expected search placeholder");
  return <TextInput {...props as TextInputProps} placeholder={placeholder} variant="search" />;
}
