import { addKeyboardListener, createKeyboardConsumption, type KeyboardEvent } from "@legendapp/spark-desktop-shortcuts/src/keyboard-manager";
import type { AsyncRegistration } from "@legendapp/spark-desktop-app/src/contracts";
import { observable } from "@legendapp/state";
import { useValue } from "@legendapp/state/react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { bindingFromEvent, formatHotkey, type HotkeyBindingState, type HotkeyDefinition, type HotkeyValue } from "./bindings";
import { setCapturing } from "./router";

export interface HotkeyCaptureProps {
  className?: string;
  disabled?: boolean;
  onCaptureChange?: (capturing: boolean) => void;
  onChange(value: HotkeyValue | null): void;
  onError?: (error: unknown) => void;
  onCleanupError?: (error: unknown, registration: AsyncRegistration) => void;
  placeholder?: string;
  value: HotkeyValue | null;
}
export interface HotkeyBindingsSettingsPageProps<Id extends string> {
  definitions: readonly HotkeyDefinition<Id>[];
  maxBindingsPerCommand?: number;
  onCaptureChange?: (capturing: boolean) => void;
  onChange(id: Id, values: readonly HotkeyValue[]): void;
  onResetAll?: () => void;
  renderFooter?: () => ReactNode;
  showTitle?: boolean;
  values: HotkeyBindingState<Id>;
}
const activeCapture$ = observable<symbol | null>(null);
/** One field records at a time, and commits what was pressed when its key is released. */
export function useHotkeyCapture(props: HotkeyCaptureProps) {
  const { disabled = false, placeholder = "Click to record", value } = props;
  const current = useRef(props); useLayoutEffect(() => { current.current = props; });
  const [id] = useState(() => Symbol("HotkeyCapture"));
  const isCapturing = useValue(() => activeCapture$.get() === id);
  const [display, setDisplay] = useState<string | null>(null), [error, setError] = useState<string | null>(null);
  const captured = useRef<{ code: number; value: string } | null>(null), started = useRef(0), lastCapturing = useRef(false);
  const notifyCapture = (active: boolean) => { if (lastCapturing.current !== active) { lastCapturing.current = active; current.current.onCaptureChange?.(active); } };
  const cancel = () => { if (activeCapture$.peek() === id) { activeCapture$.set(null); setCapturing(false); } };
  const start = () => { if (!disabled) { captured.current = null; setDisplay(null); setError(null); started.current = Date.now(); activeCapture$.set(id); setCapturing(true); } };
  useEffect(() => {
    notifyCapture(isCapturing);
    if (!isCapturing) return;
    let active = true;
    const handles: AsyncRegistration[] = [];
    const dispose = (handle: AsyncRegistration) => { void handle.remove().catch(error => { if (current.current.onCleanupError) current.current.onCleanupError(error, handle); else console.error(error); }); };
    const listener = (type: "down" | "up") => (event: KeyboardEvent) => {
      if (!active || activeCapture$.peek() !== id || !event.captured) return;
      if (event.key === "\u001b") { cancel(); return; }
      if (type === "down") {
        const binding = bindingFromEvent(event);
        if (binding) { captured.current = { code: event.keyCode, value: binding }; setDisplay(formatHotkey(binding)); }
      } else if (captured.current?.code === event.keyCode) { try { current.current.onChange(captured.current.value); } finally { cancel(); } }
    };
    const accepted = (handle: AsyncRegistration) => { if (active) handles.push(handle); else dispose(handle); };
    const failed = (error: unknown) => { if (active) { setError(error instanceof Error ? error.message : "Keyboard capture unavailable"); current.current.onError?.(error); cancel(); } };
    for (const type of ["down", "up"] as const) void addKeyboardListener(type, listener(type)).then(accepted, failed);
    void createKeyboardConsumption([], true).then(accepted, failed);
    return () => { active = false; for (const handle of handles) dispose(handle); };
  }, [isCapturing, id]);
  useEffect(() => { if (disabled) cancel(); }, [disabled]);
  useEffect(() => () => { cancel(); notifyCapture(false); }, [id]);
  return {
    isCapturing, start,
    blur: () => { if (isCapturing && Date.now() - started.current > 100) cancel(); },
    label: error ?? (isCapturing ? display || "Press keys..." : formatHotkey(value, placeholder)),
  };
}
