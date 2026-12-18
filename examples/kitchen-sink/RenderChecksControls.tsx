import { useState } from "react";
import { View, type LayoutChangeEvent } from "react-native";
import { Select, Switch } from "@legendapp/spark/ui";
import { Checkbox, RadioGroup, Select as StyledSelect, TextInput } from "@legendapp/spark/ui/uniwind";
import { cn } from "@legendapp/spark/ui/classnames";
import { ProgressIndicator } from "@legendapp/spark/ui/progress";
import { SettingsRow } from "@legendapp/spark/ui/settings";
import { Action, Group, RenderError, Value, useResults } from "./RenderChecksShared";

const options = [{ label: "Alpha", value: "alpha" }, { label: "Beta", value: "beta" }, { label: "Gamma", value: "gamma" }];
const radios = [{ label: "One", value: "one" }, { label: "Two", value: "two" }, { label: "Three", value: "three" }];
// twMerge drops the earlier conflicting width and padding; clsx drops falsy values and expands arrays and objects.
const merged = cn("w-12 px-2", false, ["h-6", { hidden: false, "py-1": true }], "w-24 px-4");
const expected = {
  cn: "h-6 py-1 w-24 px-4",
  "cn layout": "96x24",
  "progress bar sized by AppKit": "yes",
  "progress spinner sized by AppKit": "yes",
  "progress rejects out-of-range value": "E_INVALID_ARGUMENT",
};

/** Native controls whose state the flow drives with clicks and keys, plus layout facts that only native sizing produces. */
export function ControlsChecks() {
  const { record, summary } = useResults({ ...expected });
  const [enabled, setEnabled] = useState(false);
  const [checked, setChecked] = useState(false);
  const [choice, setChoice] = useState("alpha");
  const [radio, setRadio] = useState("one");
  const [text, setText] = useState("");
  const size = (name: string, need: "height" | "both") => (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    record(name, height > 0 && (need === "height" || width > 0) ? "yes" : `${width}x${height}`);
  };
  return <View className="gap-3" testID="render-controls">
    <Value testID="render-controls-checks">{summary}</Value>
    <Group title="Settings row with a Switch">
      <View testID="render-settings-row">
        <SettingsRow label="Render switch row" description="A custom control in a settings row">
          <Switch testID="render-switch" accessibilityLabel="Render switch" value={enabled} onValueChange={setEnabled} />
        </SettingsRow>
      </View>
      <Value testID="render-switch-value">{enabled ? "on" : "off"}</Value>
    </Group>
    <Group title="Select and uniwind controls">
      <Select testID="render-select" accessibilityLabel="Render select" options={options} value={choice} onValueChange={setChoice} />
      <StyledSelect testID="render-styled-select" className="w-40" accessibilityLabel="Render styled select" options={options} value={choice} onValueChange={setChoice} />
      <Action testID="render-select-next" label="Next option" onPress={() => setChoice(current => options[(options.findIndex(option => option.value === current) + 1) % options.length]!.value)} />
      <Checkbox testID="render-checkbox" className="self-start" value={checked} onValueChange={setChecked}>Render checkbox</Checkbox>
      <Value testID="render-checkbox-value">{checked ? "checked" : "unchecked"}</Value>
      <RadioGroup testID="render-radio" className="self-start" accessibilityLabel="Render radio" options={radios} value={radio} onValueChange={setRadio} />
      <Value testID="render-radio-value">{radio}</Value>
      <TextInput testID="render-text-input" className="w-64" accessibilityLabel="Render text" placeholder="Type here" value={text} onChangeText={setText} />
      <Value testID="render-text-value">{`text:${text}`}</Value>
      <Action testID="render-text-set" label="Set text" onPress={() => setText("from React")} />
    </Group>
    <Group title="cn and ProgressIndicator">
      <Value testID="render-cn">{merged}</Value>
      <View className={merged} style={{ backgroundColor: "#7c3aed" }} onLayout={event => { record("cn", merged); const { width, height } = event.nativeEvent.layout; record("cn layout", `${width}x${height}`); }} />
      <ProgressIndicator testID="render-progress-bar" value={0.25} style={{ width: 200 }} onLayout={size("progress bar sized by AppKit", "height")} />
      <ProgressIndicator testID="render-progress-spinner" variant="spinner" size="small" onLayout={size("progress spinner sized by AppKit", "both")} />
      <RenderError onResult={result => record("progress rejects out-of-range value", result)}><ProgressIndicator value={2} /></RenderError>
    </Group>
  </View>;
}
