import { useRef, useState, type ComponentType } from "react";
import { View } from "react-native";
import { EditableMarkdown, Markdown, MarkdownInput, type MarkdownInputProps, type MarkdownInputRef } from "@legendapp/spark/markdown";
import { EditableHtml, Html, HtmlInput, type HtmlInputProps, type HtmlInputRef } from "@legendapp/spark/html";
import { Action, Group, Value } from "./RenderChecksShared";

const markdown = ["# Markdown title\n\nRendered **bold** and a [link](https://example.com).", "Second **render** of _Markdown_."];
const html = ["<html><h1>HTML title</h1><p>Rendered <b>bold</b> and <i>italic</i>.</p></html>", "<html><p>Second <b>render</b> of HTML.</p></html>"];

type EditorProps = MarkdownInputProps & HtmlInputProps;
type EditorRef = MarkdownInputRef & HtmlInputRef;

/** A controlled rich-text editor with focus, blur and value actions and mirrors of what it reports. */
function Editor({ id, Input, initial, placeholder, formatting }: { id: string; Input: ComponentType<EditorProps>; initial: string; placeholder?: string; formatting?: boolean }) {
  const ref = useRef<EditorRef>(null);
  const [value, setValue] = useState("");
  const [focus, setFocus] = useState("idle");
  return <View className="gap-2">
    <View testID={`render-${id}-box`} collapsable={false} className="rounded border border-border p-2">
      <Input ref={ref} testID={`render-${id}`} accessibilityLabel={id} value={value} onChangeText={setValue} placeholder={placeholder} formatting={formatting}
        onFocus={() => setFocus("focused")} onBlur={() => setFocus("blurred")} style={{ backgroundColor: "white", color: "black" }} />
    </View>
    <Value testID={`render-${id}-value`}>{`value:${value}`}</Value>
    <Value testID={`render-${id}-focus`}>{focus}</Value>
    <View className="flex-row gap-2">
      <Action testID={`render-${id}-focus-action`} label="Focus" onPress={() => ref.current?.focus()} />
      <Action testID={`render-${id}-blur-action`} label="Blur" onPress={() => ref.current?.blur()} />
      <Action testID={`render-${id}-set`} label="Set from React" onPress={() => setValue(initial)} />
    </View>
  </View>;
}

/** Markdown and HTML rendering, editing, controlled values and the editable preview. */
export function RichTextChecks() {
  const [markdownIndex, setMarkdownIndex] = useState(0);
  const [htmlIndex, setHtmlIndex] = useState(0);
  return <View className="gap-3" testID="render-rich-text">
    <Group title="Markdown">
      <View testID="render-markdown" collapsable={false}><Markdown value={markdown[markdownIndex]!} style={{ color: "black", backgroundColor: "white" }} /></View>
      <Action testID="render-markdown-next" label="Render next Markdown" onPress={() => setMarkdownIndex(index => (index + 1) % markdown.length)} />
      <Editor id="markdown-input" Input={MarkdownInput} initial="Set **from** React" formatting />
      <Editor id="editable-markdown" Input={EditableMarkdown} initial="Preview **from** React" placeholder="Write markdown" />
    </Group>
    <Group title="HTML">
      <View testID="render-html" collapsable={false}><Html value={html[htmlIndex]!} style={{ color: "black", backgroundColor: "white" }} /></View>
      <Action testID="render-html-next" label="Render next HTML" onPress={() => setHtmlIndex(index => (index + 1) % html.length)} />
      <Editor id="html-input" Input={HtmlInput} initial="<html><p>Set <b>from</b> React</p></html>" formatting />
      <Editor id="editable-html" Input={EditableHtml} initial="<html><p>Preview <b>from</b> React</p></html>" placeholder="Write HTML" />
    </Group>
  </View>;
}
