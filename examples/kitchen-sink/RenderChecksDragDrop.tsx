import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { DragDropView } from "@legendapp/spark/drag-drop";
import { Button } from "@legendapp/spark/ui";
import { Group, RenderError, Value, useResults } from "./RenderChecksShared";

const box = { gap: 8, borderRadius: 4, borderWidth: 1, borderColor: "#9ca3af", padding: 12 } as const;
const expected = {
  "empty drag source rejected": "E_INVALID_ARGUMENT",
  "unknown payload field rejected": "E_UNSUPPORTED_OPTION",
  "reserved custom type rejected": "E_INVALID_ARGUMENT",
  "duplicate operations rejected": "E_INVALID_ARGUMENT",
  "valid custom source renders": "rendered",
};

/**
 * Drag sources and drop targets render natively, validate their payloads and options, and leave ordinary clicks to
 * their children: a source's drag recognizer fails on a click without movement and releases it to the child control.
 */
export function DragDropChecks() {
  const { record, summary } = useResults(expected);
  const [sourceChild, setSourceChild] = useState(0);
  const [targetChild, setTargetChild] = useState(0);
  const [error, setError] = useState("none");
  const onError = (event: { code: string }) => setError(event.code);
  return <View className="gap-3" testID="render-drag-drop">
    <Value testID="render-drag-drop-checks">{summary}</Value>
    <Value testID="render-drag-drop-error">{error}</Value>
    <Group title="DragDropView">
      <DragDropView testID="render-drag-source" source={{ text: "Render drag text", urls: ["https://example.com/render"] }} sourceOperations={["copy", "move"]} dragPreview="snapshot" onError={onError} style={box}>
        <Text className="text-sm text-foreground">Drag source</Text>
        <Button testID="render-drag-source-child" onPress={() => setSourceChild(count => count + 1)}>Child button</Button>
      </DragDropView>
      <Value testID="render-drag-source-child-count">{`source child:${sourceChild}`}</Value>
      <DragDropView testID="render-drop-target" acceptedTypes={["files", "text", "application/x-render-item"]} acceptedOperations={["copy"]} onDrop={() => {}} onError={onError} style={box}>
        <Text className="text-sm text-foreground">Drop target</Text>
        <Pressable testID="render-drop-target-child" accessibilityRole="button" onPress={() => setTargetChild(count => count + 1)} className="self-start rounded border border-border px-3 py-1"><Text className="text-sm text-foreground">Target child</Text></Pressable>
      </DragDropView>
      <Value testID="render-drop-target-child-count">{`target child:${targetChild}`}</Value>
      <RenderError onResult={result => record("empty drag source rejected", result)}><DragDropView source={{}} /></RenderError>
      <RenderError onResult={result => record("unknown payload field rejected", result)}><DragDropView source={{ text: "x", html: "<b>x</b>" } as never} /></RenderError>
      <RenderError onResult={result => record("reserved custom type rejected", result)}><DragDropView acceptedTypes={["text/plain"]} /></RenderError>
      <RenderError onResult={result => record("duplicate operations rejected", result)}><DragDropView source={{ text: "x" }} sourceOperations={["copy", "copy"]} /></RenderError>
      <RenderError onResult={result => record("valid custom source renders", result)}><DragDropView source={{ data: { "application/x-render-item": '{"id":1}' } }} style={{ height: 1 }} /></RenderError>
    </Group>
  </View>;
}
