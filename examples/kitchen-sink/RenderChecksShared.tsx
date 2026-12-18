import { Component, useEffect, useRef, useState, type PropsWithChildren, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";

export function Value({ testID, children }: { testID: string; children: string }) {
  return <Text testID={testID} className="text-sm text-foreground">{children}</Text>;
}

export function Action({ testID, label, onPress }: { testID: string; label: string; onPress: () => void }) {
  return <Pressable testID={testID} accessibilityRole="button" onPress={onPress} className="self-start rounded border border-border bg-surface px-3 py-1">
    <Text className="text-sm text-foreground">{label}</Text>
  </Pressable>;
}

export function Group({ title, children }: PropsWithChildren<{ title: string }>) {
  return <View className="gap-2 rounded border border-border bg-surface p-3">
    <Text className="text-base font-semibold text-foreground">{title}</Text>
    {children}
  </View>;
}

/** Renders `children` and records the code of the error it throws during render, or "rendered" if it does not throw. */
export class RenderError extends Component<{ children: ReactNode; onResult: (result: string) => void }, { error?: unknown }> {
  state: { error?: unknown } = {};
  static getDerivedStateFromError(error: unknown) { return { error }; }
  componentDidMount() { if (!this.state.error) this.props.onResult("rendered"); }
  componentDidCatch(error: unknown) { this.props.onResult((error as { code?: string }).code ?? String(error)); }
  render() { return this.state.error ? null : this.props.children; }
}

/**
 * Collects named in-app results and shows `passed` once every expected result matches, the mismatches after
 * `timeoutMs`, or `running` before then.
 */
export function useResults(expected: Readonly<Record<string, string>>, timeoutMs = 10000) {
  const [results, setResults] = useState<Record<string, string>>({});
  const [expired, setExpired] = useState(false);
  const record = useRef((name: string, value: string) => setResults(previous => previous[name] === value ? previous : { ...previous, [name]: value })).current;
  useEffect(() => { const timer = setTimeout(() => setExpired(true), timeoutMs); return () => clearTimeout(timer); }, [timeoutMs]);
  const mismatches = Object.entries(expected).filter(([name, value]) => results[name] !== value)
    .map(([name, value]) => `${name}: ${results[name] ?? "missing"} (expected ${value})`);
  const summary = !mismatches.length ? "passed" : expired ? mismatches.join("; ") : "running";
  return { record, summary };
}
