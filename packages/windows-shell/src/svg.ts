type Svg = typeof import("react-native-svg");
let svg: Svg | null | undefined;
/** Optional: only a few icons are drawings, and without it a `Spinner` is React Native's. */
export function optionalSvg(): Svg | null {
  if (svg === undefined) try { svg = require("react-native-svg") as Svg; } catch { svg = null; }
  return svg;
}
