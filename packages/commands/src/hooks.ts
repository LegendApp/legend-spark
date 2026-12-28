import { SparkError, type AsyncRegistration } from "@legendapp/spark-desktop-app/src/contracts";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { HotkeyRegistration, HotkeyRegistrationOptions, HotkeyRouter, HotkeyScope } from "./router";

export type HotkeyRegistrationState = { status: "loading" } | { status: "ready"; registration: HotkeyRegistration } | { status: "error"; error: Error; registration?: HotkeyRegistration };
export type UseRoutedHotkeysOptions<Id extends string> = HotkeyRegistrationOptions<Id> & { router: HotkeyRouter; onError?: (error: Error) => void; onCleanupError?: (error: unknown, registration: AsyncRegistration) => void };
export function useRoutedHotkeys<Id extends string>(options: UseRoutedHotkeysOptions<Id>): HotkeyRegistrationState {
  const current = useRef(options); useLayoutEffect(() => { current.current = options; });
  const [state, setState] = useState<HotkeyRegistrationState>({ status: "loading" });
  const owner = useRef<HotkeyRegistration | undefined>(undefined), transition = useRef<Promise<unknown>>(Promise.resolve()), retry = useRef<HotkeyRegistration | undefined>(undefined);
  const { router, definitions, bindings, priority, scope, enabled = true } = options;
  // Inline definition/binding literals must not rebuild native keyboard consumption every render.
  const definitionKey = JSON.stringify(definitions);
  const bindingKey = bindings === undefined ? "" : JSON.stringify(bindings);
  const handlerIds = JSON.stringify(definitions.filter(definition => Object.hasOwn(options.handlers, definition.id)).map(definition => definition.id));
  useEffect(() => {
    let active = true, registration: HotkeyRegistration | undefined;
    const report = (cause: unknown) => {
      if (!active) return;
      const error = cause instanceof Error ? cause : new SparkError("E_NATIVE", "Command registration failed", { cause });
      setState({ status: "error", error, registration }); current.current.onError?.(error);
    };
    const dispose = async (handle: HotkeyRegistration) => {
      try { await handle.remove(); if (retry.current === handle) retry.current = undefined; }
      catch (error) { retry.current = handle; if (current.current.onCleanupError) current.current.onCleanupError(error, handle); else console.error(error); throw error; }
    };
    setState({ status: "loading" });
    const handlers = Object.fromEntries(definitions.filter(definition => Object.hasOwn(options.handlers, definition.id)).map(definition => [definition.id, (context: Parameters<NonNullable<typeof options.handlers[Id]>>[0]) => {
      if (!active) return false;
      const handler = Object.hasOwn(current.current.handlers, definition.id) ? current.current.handlers[definition.id] : undefined; return handler ? handler(context) : false;
    }])) as typeof options.handlers;
    const setup = transition.current.catch(() => {}).then(async () => {
      if (retry.current) await dispose(retry.current);
      if (!active) return;
      const handle = await router.register({ definitions, bindings, priority, scope, handlers, enabled });
      registration = handle;
      if (!active) { await dispose(handle); return; }
      owner.current = handle;
      if ((current.current.enabled ?? true) !== enabled) await handle.setEnabled(current.current.enabled ?? true);
      if (active) setState({ status: "ready", registration: handle });
    }).catch(report);
    transition.current = setup;
    return () => {
      active = false; if (owner.current === registration) owner.current = undefined;
      if (registration) transition.current = setup.then(() => dispose(registration!)).catch(() => {});
    };
  }, [router, definitionKey, bindingKey, priority, handlerIds, scope?.kind, scope?.kind === "window" ? scope.windowId : undefined]);
  useEffect(() => {
    const handle = owner.current;
    if (handle) void handle.setEnabled(enabled).then(() => {
      if (owner.current === handle) setState(previous => previous.status === "ready" && previous.registration === handle ? previous : { status: "ready", registration: handle });
    }, cause => {
      if (owner.current !== handle) return;
      const error = cause instanceof Error ? cause : new SparkError("E_NATIVE", "Command enablement failed", { cause });
      setState({ status: "error", error, registration: handle }); current.current.onError?.(error);
    });
  }, [enabled]);
  return state;
}
export interface HotkeySuspensionOptions {
  active: boolean; router: HotkeyRouter; scope?: HotkeyScope;
  onError?: (error: unknown) => void; onCleanupError?: (error: unknown, registration: AsyncRegistration) => void;
}
export function useHotkeySuspension(options: HotkeySuspensionOptions): void {
  const current = useRef(options); useLayoutEffect(() => { current.current = options; });
  const { active, router, scope } = options;
  useEffect(() => {
    if (!active) return;
    let mounted = true, registration: AsyncRegistration | undefined;
    const dispose = (handle: AsyncRegistration) => { void handle.remove().catch(error => { if (current.current.onCleanupError) current.current.onCleanupError(error, handle); else console.error(error); }); };
    void router.suspend(scope).then(handle => { registration = handle; if (!mounted) dispose(handle); }, error => {
      if (mounted) { if (current.current.onError) current.current.onError(error); else console.error(error); }
    });
    return () => { mounted = false; if (registration) dispose(registration); };
  }, [active, router, scope?.kind, scope?.kind === "window" ? scope.windowId : undefined]);
}
