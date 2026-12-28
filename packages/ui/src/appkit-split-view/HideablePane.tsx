import { HiddenPane } from "@legendapp/spark-windows-shell";
import { useContext } from "react";
import { View, type ViewProps } from "react-native";

/** A view that keeps everything in it while `hidden`, including where its lists are scrolled. */
export function HideablePane({ hidden, style, ...props }: ViewProps & { hidden: boolean }) {
  const outer = useContext(HiddenPane);
  return <HiddenPane value={outer || hidden}><View {...props} style={[style, hidden && { display: "none" }]} /></HiddenPane>;
}
