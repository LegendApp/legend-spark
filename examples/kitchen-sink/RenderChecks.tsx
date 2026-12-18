import { useState, type ComponentType } from "react";
import { ScrollView, View } from "react-native";
import { ControlsChecks } from "./RenderChecksControls";
import { DragDropChecks } from "./RenderChecksDragDrop";
import { HotkeyChecks } from "./RenderChecksHotkeys";
import { OverlayChecks } from "./RenderChecksOverlays";
import { RichTextChecks } from "./RenderChecksRichText";
import { Action, Value } from "./RenderChecksShared";
import { WebViewChecks } from "./RenderChecksWebView";

const sections: Record<string, ComponentType> = {
  controls: ControlsChecks,
  "rich-text": RichTextChecks,
  webview: WebViewChecks,
  overlays: OverlayChecks,
  "drag-drop": DragDropChecks,
  hotkeys: HotkeyChecks,
};

/**
 * The `--spark-gate-report rendering` screen: UI, Markdown/HTML, WebView, drag-and-drop and hotkey components that the
 * e2e/flows/rendering flows drive. Each flow opens one section so its components mount alone.
 */
export function RenderChecks() {
  const [section, setSection] = useState<string>();
  const Section = section ? sections[section] : undefined;
  return <View style={{ flex: 1 }} className="bg-background" testID="render-root">
    <View className="flex-row flex-wrap gap-2 p-3">
      {Object.keys(sections).map(name => <Action key={name} testID={`render-tab-${name}`} label={name} onPress={() => setSection(name)} />)}
    </View>
    <Value testID="render-section">{section ?? "none"}</Value>
    <ScrollView testID="render-scroll" style={{ flex: 1 }} contentContainerStyle={{ padding: 16, gap: 12 }}>
      {Section ? <Section key={section} /> : null}
    </ScrollView>
  </View>;
}
