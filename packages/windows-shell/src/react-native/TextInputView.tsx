import { type ComponentProps, useLayoutEffect, useRef, useState } from "react";
import WindowsTextInput, { Commands, type TextEvent } from "@legendapp/spark/react-native-windows/Libraries/Components/TextInput/WindowsTextInputNativeComponent";
import useMergeRefs from "@legendapp/spark/react-native-windows/Libraries/Utilities/useMergeRefs";

import { useKeyFocus } from "../useKeyFocus";

// Babel reserves an export named Commands for generated ones.
export * from "@legendapp/spark/react-native-windows/Libraries/Components/TextInput/WindowsTextInputNativeComponent";

const mounting = 2 ** 30;
const blank = "\u200B";

/**
 * Metro puts this in place of the native view inside React Native's `TextInput`, which drops text in two ways.
 *
 * Letters typed quickly: the view takes its text from its state whenever the state has the event count it was mounted with. That
 * count is 0, and so is the count the first typed letter reports, so that letter came back and replaced what was typed after it.
 * Mounting with a count no letter reports leaves the state alone after that. React Native only keeps that count for a view with text.
 *
 * Text set after Enter or after the field loses focus: the view ignores text set with an older event count than its own, and
 * React Native does not notice that those two events also raise it. This keeps count of them.
 *
 * Enter right after a letter: it arrives before the render with that letter, and a handler that reads the app's state would miss it.
 * So it waits for that render.
 *
 * Its lines end in a carriage return. Apps get "\n", as on every other platform, and so the text they give back is the same.
 *
 * It also keeps the keys for typing with the field, also where they are shortcuts.
 */
export default function TextInputView(received: ComponentProps<typeof WindowsTextInput>) {
  const { mostRecentEventCount, onBlur, onChange, onEndEditing, onFocus, onSubmitEditing, ref, text, ...props } = received;
  const { value } = props;
  const view = useRef<React.ComponentRef<typeof WindowsTextInput>>(null);
  // React Native renders this with new props each time, so the first ones mean that the view is being mounted.
  const [first] = useState(received);
  const mounted = received !== first;
  const [startsBlank] = useState(!text);
  const native = useRef({ changed: 0, count: 0, text: text ?? "" });
  const waitingSubmit = useRef<TextEvent>(null);
  const focus = useKeyFocus(props.multiline ? "paragraphs" : "text", { onBlur, onFocus });
  const mergedRef = useMergeRefs(view, ref);
  const count = ({ nativeEvent }: TextEvent) => {
    nativeEvent.text = nativeEvent.text.replace(/\r\n?/g, "\n");
    native.current.count = nativeEvent.eventCount;
    native.current.text = nativeEvent.text;
  };
  const changing = (event: TextEvent) => {
    count(event);
    native.current.changed = event.nativeEvent.eventCount;
    onChange?.(event);
  };
  const submitting = (event: TextEvent) => {
    count(event);
    if (mostRecentEventCount < native.current.changed) waitingSubmit.current = event;
    else onSubmitEditing?.(event);
  };
  useLayoutEffect(() => {
    const event = waitingSubmit.current;
    if (!event || mostRecentEventCount < native.current.changed) return;
    waitingSubmit.current = null;
    onSubmitEditing?.(event);
  }, [mostRecentEventCount, onSubmitEditing]);
  useLayoutEffect(() => {
    if (startsBlank && view.current) Commands.setTextAndSelection(view.current, 0, "", 0, 0);
  }, [startsBlank]);
  useLayoutEffect(() => {
    // A render from before the last letter has old text, and one with the letter follows. A field without a value keeps what is typed.
    if (!view.current || typeof value !== "string" || value === native.current.text || mostRecentEventCount < native.current.changed) return;
    native.current.text = value;
    Commands.setTextAndSelection(view.current, native.current.count, value, -1, -1);
  }, [mostRecentEventCount, value]);
  return (
    <WindowsTextInput
      {...props}
      {...focus}
      mostRecentEventCount={mounted ? mounting + 1 + mostRecentEventCount : mounting}
      onChange={changing}
      onEndEditing={(event: TextEvent) => { count(event); onEndEditing?.(event); }}
      onSubmitEditing={submitting}
      ref={mergedRef}
      text={mounted ? text : text || blank}
    />
  );
}
