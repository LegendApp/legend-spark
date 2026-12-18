import { useMemo, useState } from "react";
import { View } from "react-native";
import {
  HotkeyBindingsSettingsContent, HotkeyBindingsSettingsPage, HotkeyCapture, createHotkeyRouter, getDefaultHotkeyBindings, useHotkeySuspension, useRoutedHotkeys,
  type HotkeyBindingState, type HotkeyDefinition, type HotkeyRouter,
} from "@legendapp/spark/shortcuts/commands";
import { Action, Group, Value } from "./RenderChecksShared";

const routed: readonly HotkeyDefinition<"save">[] = [{ id: "save", title: "Save", defaultBindings: ["Cmd+Shift+S"] }];
const invalid = [{ id: "save", title: "Save", defaultBindings: [] }, { id: "save", title: "Save again", defaultBindings: [] }] as const satisfies readonly HotkeyDefinition<"save">[];
const commands: readonly HotkeyDefinition<"save" | "open" | "find">[] = [
  { id: "save", title: "Save", defaultBindings: ["Cmd+S"] },
  { id: "open", title: "Open", defaultBindings: ["Cmd+O"] },
  { id: "find", title: "Find", defaultBindings: ["Cmd+S"] },
];
const single: readonly HotkeyDefinition<"sidebar">[] = [{ id: "sidebar", title: "Toggle sidebar", defaultBindings: ["Cmd+T"] }];
const defaults = <Id extends string>(definitions: readonly HotkeyDefinition<Id>[]) =>
  Object.fromEntries(definitions.map(definition => [definition.id, getDefaultHotkeyBindings(definition)])) as HotkeyBindingState<Id>;
const describe = <Id extends string>(values: HotkeyBindingState<Id>) => Object.entries(values).map(([id, list]) => `${id}=${(list as string[]).join(",")}`).join(" ");

/** A real router whose native registrations, enablement, removals and suspensions are logged as they resolve. */
function useLoggedRouter(log: (entry: string) => void): HotkeyRouter {
  return useMemo(() => {
    const router = createHotkeyRouter();
    return {
      ...router,
      async register(options) {
        const handle = await router.register(options);
        const bindings = Object.values<readonly string[] | undefined>(options.bindings ?? {}).flatMap(list => list ?? []);
        log(`register ${bindings.join(",") || "default"} enabled=${options.enabled ?? true}`);
        return {
          async remove() { await handle.remove(); log("remove"); },
          async setEnabled(enabled) { await handle.setEnabled(enabled); log(`enabled ${enabled}`); },
        };
      },
      async suspend(scope) {
        const handle = await router.suspend(scope);
        const name = scope?.kind === "window" ? `window:${scope.windowId}` : "application";
        log(`suspend ${name}`);
        return { async remove() { await handle.remove(); log(`resume ${name}`); } };
      },
    };
  }, [log]);
}

function Routed({ router, enabled, binding }: { router: HotkeyRouter; enabled: boolean; binding?: string }) {
  const state = useRoutedHotkeys({ router, definitions: routed, bindings: binding ? { save: [binding] } : undefined, enabled, handlers: { save: () => true } });
  return <Value testID="render-hotkeys-state">{state.status === "error" ? `error ${(state.error as { code?: string }).code}` : state.status}</Value>;
}

function Invalid({ router }: { router: HotkeyRouter }) {
  const state = useRoutedHotkeys({ router, definitions: invalid, handlers: {} });
  return <Value testID="render-hotkeys-invalid">{state.status === "error" ? `error ${(state.error as { code?: string }).code}` : state.status}</Value>;
}

function Suspension({ router, active }: { router: HotkeyRouter; active: boolean }) {
  useHotkeySuspension({ router, active, scope: { kind: "window", windowId: "main" } });
  return null;
}

/**
 * Routed hotkey registration, enablement, rebinding and removal through a real router; suspension; capture start and
 * cancellation; and the bindings settings content and page editing their controlled values.
 */
export function HotkeyChecks() {
  const [entries, setEntries] = useState<string[]>([]);
  const log = useMemo(() => (entry: string) => setEntries(previous => [...previous, entry]), []);
  const router = useLoggedRouter(log);
  const [mounted, setMounted] = useState(true);
  const [enabled, setEnabled] = useState(true);
  const [binding, setBinding] = useState<string>();
  const [suspended, setSuspended] = useState(false);
  const [capture, setCapture] = useState("idle");
  const [captureDisabled, setCaptureDisabled] = useState(false);
  const [captured, setCaptured] = useState<string | null>("Cmd+K");
  const [values, setValues] = useState(() => defaults(commands));
  const [singleValues, setSingleValues] = useState(() => defaults(single));
  return <View className="gap-3" testID="render-hotkeys">
    <Group title="useRoutedHotkeys and useHotkeySuspension">
      {mounted ? <Routed router={router} enabled={enabled} binding={binding} /> : <Value testID="render-hotkeys-state">unmounted</Value>}
      <Invalid router={router} />
      <Suspension router={router} active={suspended} />
      <Value testID="render-hotkeys-log">{entries.join(" | ")}</Value>
      <View className="flex-row flex-wrap gap-2">
        <Action testID="render-hotkeys-disable" label="Disable" onPress={() => setEnabled(false)} />
        <Action testID="render-hotkeys-rebind" label="Rebind" onPress={() => setBinding("Cmd+Shift+D")} />
        <Action testID="render-hotkeys-unmount" label="Unmount" onPress={() => setMounted(false)} />
        <Action testID="render-hotkeys-suspend" label="Toggle suspension" onPress={() => setSuspended(value => !value)} />
      </View>
    </Group>
    <Group title="HotkeyCapture">
      <View testID="render-hotkeys-capture" collapsable={false} className="self-start">
        <HotkeyCapture value={captured} disabled={captureDisabled} onChange={setCaptured} onCaptureChange={active => setCapture(active ? "capturing" : "idle")} onError={error => setCapture(`error ${String(error)}`)} />
      </View>
      <Value testID="render-hotkeys-capture-state">{capture}</Value>
      <Value testID="render-hotkeys-captured">{`captured:${captured ?? "none"}`}</Value>
      <Action testID="render-hotkeys-capture-disable" label="Disable capture" onPress={() => setCaptureDisabled(true)} />
    </Group>
    <Group title="HotkeyBindingsSettingsContent">
      <View testID="render-hotkeys-content" collapsable={false}>
        <HotkeyBindingsSettingsContent definitions={commands} values={values} onChange={(id, next) => setValues(previous => ({ ...previous, [id]: next }))} />
      </View>
      <Value testID="render-hotkeys-values">{describe(values)}</Value>
    </Group>
    <Group title="HotkeyBindingsSettingsPage">
      <View testID="render-hotkeys-page" collapsable={false} style={{ height: 240 }}>
        <HotkeyBindingsSettingsPage definitions={single} maxBindingsPerCommand={1} showTitle={false} values={singleValues} onChange={(id, next) => setSingleValues(previous => ({ ...previous, [id]: next }))} />
      </View>
      <Value testID="render-hotkeys-page-values">{describe(singleValues)}</Value>
    </Group>
  </View>;
}
