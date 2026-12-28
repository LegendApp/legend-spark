import { fonts } from "./fonts";

/** WinUI's own color tokens, as #RRGGBB or #RRGGBBAA, for the light, dark and contrast themes. */
export interface AccentPalette { base: string; light1: string; light2: string; light3: string; dark1: string; dark2: string; dark3: string }
/** The user's contrast theme. */
export interface ContrastColors {
  window: string; windowText: string; button: string; buttonText: string; highlight: string; highlightText: string; hotlight: string; grayText: string;
}
/** What Windows reports. `SparkWindowsShell` sends this shape. */
export interface SystemAppearance {
  dark: boolean;
  highContrast: boolean;
  accent: AccentPalette;
  system: ContrastColors;
  animations: boolean;
  transparency: boolean;
  textScale: number;
}

const light = {
  text: "#000000e4", textSecondary: "#0000009e", textTertiary: "#00000072", textDisabled: "#0000005c",
  control: "#ffffffb3", controlHover: "#f9f9f980", controlPressed: "#f9f9f94d", controlDisabled: "#f9f9f94d", controlFocused: "#ffffff",
  controlSolid: "#ffffff", controlOff: "#00000006", controlOffHover: "#0000000f", controlOffPressed: "#00000018",
  subtleHover: "#00000009", subtlePressed: "#00000006", subtleSelected: "#00000009",
  stroke: "#0000000f", strokeBottom: "#00000029", strokeStrong: "#0000009c", strokeStrongDisabled: "#00000037", track: "#0000009c",
  card: "#ffffffb3", cardStroke: "#0000000f", divider: "#0000000f", surfaceStroke: "#75757566",
  window: "#f3f3f3", layer: "#f9f9f9", content: "#ffffff", flyout: "#fcfcfc", sidebar: "#eeeeee", smoke: "#0000004d",
  focusOuter: "#000000e4", focusInner: "#ffffffb3",
  critical: "#c42b1c", criticalFill: "#fde7e9", caution: "#9d5d00", cautionFill: "#fff4ce", success: "#0f7b0f", successFill: "#dff6dd",
  scrollThumb: "#00000072", shadow: "#00000024",
};
export type WindowsColors = typeof light & {
  accent: string; accentHover: string; accentPressed: string; accentDisabled: string; accentText: string; onAccent: string; onAccentDisabled: string;
  selection: string; onSelection: string;
};
const dark: typeof light = {
  text: "#ffffff", textSecondary: "#ffffffc5", textTertiary: "#ffffff87", textDisabled: "#ffffff5d",
  control: "#ffffff0f", controlHover: "#ffffff15", controlPressed: "#ffffff08", controlDisabled: "#ffffff0b", controlFocused: "#1e1e1eb3",
  controlSolid: "#454545", controlOff: "#00000019", controlOffHover: "#ffffff0b", controlOffPressed: "#ffffff12",
  subtleHover: "#ffffff0f", subtlePressed: "#ffffff0a", subtleSelected: "#ffffff0f",
  stroke: "#ffffff12", strokeBottom: "#ffffff18", strokeStrong: "#ffffff9a", strokeStrongDisabled: "#ffffff28", track: "#ffffff9a",
  card: "#ffffff0d", cardStroke: "#00000019", divider: "#ffffff15", surfaceStroke: "#75757566",
  window: "#202020", layer: "#282828", content: "#272727", flyout: "#2c2c2c", sidebar: "#1c1c1c", smoke: "#0000004d",
  focusOuter: "#ffffff", focusInner: "#000000b3",
  critical: "#ff99a4", criticalFill: "#442726", caution: "#fce100", cautionFill: "#433519", success: "#6ccb5f", successFill: "#393d1b",
  scrollThumb: "#ffffff8b", shadow: "#00000042",
};

const withAlpha = (color: string, alpha: number) => color.slice(0, 7) + Math.round(alpha * 255).toString(16).padStart(2, "0");

/** A contrast theme has eight colors and no translucency. Borders carry what fills and shadows did. */
function contrastColors(system: ContrastColors): WindowsColors {
  const { window, windowText, button, buttonText, highlight, highlightText, hotlight, grayText } = system;
  return {
    text: windowText, textSecondary: windowText, textTertiary: windowText, textDisabled: grayText,
    control: button, controlHover: button, controlPressed: button, controlDisabled: button, controlFocused: button,
    controlSolid: button, controlOff: button, controlOffHover: button, controlOffPressed: button,
    // Hover shows as a filled row. Its text keeps its color, so the fill has to stay the window's own.
    subtleHover: window, subtlePressed: window, subtleSelected: window,
    stroke: buttonText, strokeBottom: buttonText, strokeStrong: buttonText, strokeStrongDisabled: grayText, track: buttonText,
    card: window, cardStroke: windowText, divider: windowText, surfaceStroke: windowText,
    window, layer: window, content: window, flyout: window, sidebar: window, smoke: "#000000b3",
    focusOuter: windowText, focusInner: window,
    critical: windowText, criticalFill: window, caution: windowText, cautionFill: window, success: windowText, successFill: window,
    scrollThumb: buttonText, shadow: "#00000000",
    accent: highlight, accentHover: highlight, accentPressed: highlight, accentDisabled: grayText, accentText: hotlight,
    onAccent: highlightText, onAccentDisabled: window, selection: highlight, onSelection: highlightText,
  };
}

export function windowsColors({ accent, dark: isDark, highContrast, system }: Pick<SystemAppearance, "accent" | "dark" | "highContrast" | "system">): WindowsColors {
  if (highContrast) return contrastColors(system);
  const fill = isDark ? accent.light2 : accent.dark1;
  return {
    ...(isDark ? dark : light),
    accent: fill, accentHover: withAlpha(fill, 0.9), accentPressed: withAlpha(fill, 0.8), accentDisabled: isDark ? "#ffffff28" : "#00000037",
    accentText: isDark ? accent.light3 : accent.dark2,
    onAccent: isDark ? "#000000" : "#ffffff", onAccentDisabled: isDark ? "#ffffff87" : "#ffffff",
    selection: accent.base, onSelection: "#ffffff",
  };
}

/** Windows 11's default blue, until Windows reports the user's. */
export const defaultAppearance: SystemAppearance = {
  dark: false, highContrast: false, animations: true, transparency: true, textScale: 1,
  accent: { base: "#0078d4", light1: "#0093f9", light2: "#60ccfe", light3: "#98ecfe", dark1: "#005eb7", dark2: "#003d92", dark3: "#001968" },
  system: { window: "#000000", windowText: "#ffffff", button: "#000000", buttonText: "#ffffff", highlight: "#8ee3f0", highlightText: "#263b50", hotlight: "#75e9fc", grayText: "#a6a6a6" },
};

/** A color with nothing showing through, for what cannot draw a transparent one. Both are #RRGGBB or #RRGGBBAA. */
export function opaque(color: string, background: string): string {
  const channels = (hex: string) => [1, 3, 5, 7].map((start) => Number.parseInt(hex.slice(start, start + 2) || "ff", 16));
  const top = channels(color), under = channels(background), alpha = top[3] / 255;
  return `#${[0, 1, 2].map((index) => Math.round(top[index] * alpha + under[index] * (1 - alpha)).toString(16).padStart(2, "0")).join("")}`;
}

/** The type ramp. Text under 20 units uses the Small optical size and larger text the Display one, as WinUI does. */
export const windowsType = {
  caption: { fontFamily: fonts.small, fontSize: 12, lineHeight: 16 },
  body: { fontFamily: fonts.interface, fontSize: 14, lineHeight: 20 },
  bodyStrong: { fontFamily: fonts.interface, fontSize: 14, fontWeight: "600", lineHeight: 20 },
  subtitle: { fontFamily: fonts.display, fontSize: 20, fontWeight: "600", lineHeight: 28 },
  title: { fontFamily: fonts.display, fontSize: 28, fontWeight: "600", lineHeight: 36 },
} as const;
export const windowsRadius = { control: 4, overlay: 8 } as const;

/** The colors `PlatformColor` gives, by AppKit's names for code shared with macOS and by WinUI's. */
export const platformColorNames: Readonly<Record<string, keyof WindowsColors>> = {
  labelColor: "text", label: "text", textColor: "text", controlTextColor: "text",
  secondaryLabelColor: "textSecondary", secondaryLabel: "textSecondary",
  tertiaryLabelColor: "textTertiary", quaternaryLabelColor: "textTertiary", placeholderTextColor: "textTertiary",
  disabledControlTextColor: "textDisabled",
  separatorColor: "divider", gridColor: "divider",
  windowBackgroundColor: "window", systemBackground: "window", controlBackgroundColor: "content", textBackgroundColor: "content", underPageBackgroundColor: "sidebar",
  controlColor: "control", controlAccentColor: "accent", linkColor: "accentText",
  // A chosen row is only slightly darker on Windows, so its text keeps its color.
  selectedContentBackgroundColor: "subtleSelected", alternateSelectedControlTextColor: "text", selectedTextBackgroundColor: "selection",
  unemphasizedSelectedContentBackgroundColor: "subtleSelected",
  systemRed: "critical", systemRedColor: "critical", systemOrange: "caution", systemOrangeColor: "caution", systemYellowColor: "caution",
  systemGreen: "success", systemGreenColor: "success", systemBlue: "accentText", systemBlueColor: "accentText",
  // What React Native draws itself: scroll bars, focus rectangles and tooltips.
  ScrollBarThumbFill: "scrollThumb", ScrollBarThumbFillPointerOver: "scrollThumb", ScrollBarThumbFillPressed: "scrollThumb", ScrollBarThumbFillDisabled: "strokeStrongDisabled", ScrollBarTrackFill: "flyout",
  ScrollBarButtonArrowForeground: "scrollThumb", ScrollBarButtonArrowForegroundPointerOver: "textSecondary", ScrollBarButtonArrowForegroundPressed: "textSecondary", ScrollBarButtonArrowForegroundDisabled: "strokeStrongDisabled",
  FocusVisualPrimary: "focusOuter", FocusVisualSecondary: "focusInner", ToolTipBackground: "flyout", ToolTipForeground: "text",
};
