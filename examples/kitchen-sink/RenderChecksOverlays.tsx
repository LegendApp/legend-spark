import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Button } from "@legendapp/spark/ui";
import { Sheet } from "@legendapp/spark/ui/sheet";
import { SwipeActions } from "@legendapp/spark/ui/swipe";
import { Group, RenderError, Value, useResults } from "./RenderChecksShared";

const archive = [{ id: "archive", title: "Archive", symbol: "archivebox", color: "#2563eb" }];
const expected = {
  "swipe rejects a non-hex color": "E_INVALID_ARGUMENT",
  "swipe rejects duplicate action IDs": "E_INVALID_ARGUMENT",
};

/** Reports when it mounts and when React finally unmounts it. */
function Lifecycle({ onChange }: { onChange: (state: string) => void }) {
  useEffect(() => { onChange("mounted"); return () => onChange("unmounted"); }, [onChange]);
  return null;
}

/**
 * The flow clicks a React button inside an AppKit sheet. Swipe rows
 * pass ordinary clicks through to their content while closed.
 */
export function OverlayChecks() {
  const { record, summary } = useResults(expected);
  const [sheet, setSheet] = useState(false);
  const [sheetContent, setSheetContent] = useState("none");
  const [sheetStatus, setSheetStatus] = useState("closed");
  const [swipe, setSwipe] = useState("none");
  const [error, setError] = useState("none");
  return <View className="gap-3" testID="render-overlays">
    <Value testID="render-overlays-checks">{summary}</Value>
    <Value testID="render-overlays-error">{error}</Value>
    <Group title="Sheet">
      <Button testID="render-sheet-open" onPress={() => { setSheetStatus("open"); setSheet(true); }}>Open sheet</Button>
      <Sheet testID="render-sheet" visible={sheet} onCancel={() => { setSheetStatus("cancelled"); setSheet(false); }} onError={event => setError(event.code)}>
        <View testID="render-sheet-content" collapsable={false} style={{ width: 280, height: 120 }} className="gap-2 bg-surface p-4">
          <Lifecycle onChange={setSheetContent} />
          <Text className="text-sm text-foreground">Sheet content</Text>
          <Pressable testID="render-sheet-done" accessibilityRole="button" onPress={() => { setSheetStatus("done in sheet"); setSheet(false); }}><Text className="text-sm text-foreground">Done</Text></Pressable>
        </View>
      </Sheet>
      <Value testID="render-sheet-status">{sheetStatus}</Value>
      <Value testID="render-sheet-content-state">{sheetContent}</Value>
    </Group>
    <Group title="SwipeActions">
      <SwipeActions testID="render-swipe" trailingActions={archive} onAction={id => setSwipe(`action:${id}`)} onError={event => setError(event.code)} style={{ height: 44 }}>
        <Pressable testID="render-swipe-row" accessibilityRole="button" onPress={() => setSwipe("row pressed")} className="h-11 justify-center bg-surface px-3">
          <Text className="text-sm text-foreground">Swipe row content</Text>
        </Pressable>
      </SwipeActions>
      <Value testID="render-swipe-status">{swipe}</Value>
      <RenderError onResult={result => record("swipe rejects a non-hex color", result)}>
        <SwipeActions trailingActions={[{ ...archive[0]!, color: "blue" }]} onAction={() => {}} />
      </RenderError>
      <RenderError onResult={result => record("swipe rejects duplicate action IDs", result)}>
        <SwipeActions leadingActions={archive} trailingActions={archive} onAction={() => {}} />
      </RenderError>
    </Group>
  </View>;
}
