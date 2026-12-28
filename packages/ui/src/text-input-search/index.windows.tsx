import { SparkError, type Availability } from "@legendapp/spark-desktop-app/src/contracts";
import { opaque, useWindowsColors, WindowAppearanceContext } from "@legendapp/spark-windows-shell";
import { useContext } from "react";

import { appearance as validateAppearance } from "../specialized";
import type { TextInputProps } from "../types";
import { TextInput } from "../windows/TextInput";
import type { TextInputSearchProps } from "./index";

export type * from "./index";
export const getSearchAvailability = (): Availability => ({ available: true });

/** The box of `TextInput`'s `search` variant, in either appearance. */
export function TextInputSearch({ appearance = "system", placeholder = "", ...props }: TextInputSearchProps) {
  validateAppearance(appearance);
  if (typeof placeholder !== "string") throw new SparkError("E_INVALID_ARGUMENT", "Expected search placeholder");
  const inherited = useContext(WindowAppearanceContext);
  return (
    <WindowAppearanceContext.Provider value={appearance === "system" ? inherited : appearance}>
      {appearance === "system" ? <TextInput {...(props as TextInputProps)} placeholder={placeholder} variant="search" /> : <OpaqueInput {...props} placeholder={placeholder} />}
    </WindowAppearanceContext.Provider>
  );
}
/** The usual box lets the window show through, which may be in the other appearance. */
function OpaqueInput({ style, ...props }: Omit<TextInputSearchProps, "appearance">) {
  const { control, window } = useWindowsColors();
  return <TextInput {...(props as TextInputProps)} style={[{ backgroundColor: opaque(control, window) }, style]} variant="search" />;
}
