import { createElement } from "react";
import { defaultAppearance } from "../../packages/windows-shell/src/core/theme";

type Listener = (event: any) => void;
const listeners = new Map<string, Set<Listener>>();
/** Every module's events, as React Native's own emitters share one. */
export const DeviceEventEmitter = {
  addListener(name: string, listener: Listener) {
    if (!listeners.has(name)) listeners.set(name, new Set());
    listeners.get(name)!.add(listener);
    return { remove() { listeners.get(name)!.delete(listener); } };
  },
  emit(name: string, event: unknown) { for (const listener of [...listeners.get(name) ?? []]) listener(event); },
};
export class NativeEventEmitter { addListener = DeviceEventEmitter.addListener; }

/** The part of `SparkWindowsShell` that every surface calls. Tests replace what they are about. */
export const shell: Record<string, (...args: any[]) => any> = {
  configureTitleBar: async () => JSON.stringify({ active: true, fullscreen: false, height: 48, left: 0, maximized: false, right: 138, scale: 1, title: "Native title" }),
  findUsableWindow: (id: string) => id || "main",
  getAppIcon: async () => "data:app",
  getMissingFixes: () => "",
  getModifiers: () => 0,
  getTheme: () => JSON.stringify(defaultAppearance),
  getWindowAppearance: () => "",
  getWindowChrome: () => "",
  monitorKeyboard: async () => {},
  setAccessKeys: async () => {},
  setKeyFocus() {},
  setKeyRules: async () => {},
};
export const nativeModules: Record<string, object | undefined> = { SparkWindowsShell: shell };
export const TurboModuleRegistry = { get: (name: string) => nativeModules[name] ?? null };

const flatten = (style: any): any => Array.isArray(style) ? Object.assign({}, ...style.map(flatten)) : style || undefined;
class Value { constructor(public value: number) {} setValue(value: number) { this.value = value; } interpolate() { return 0; } }
const animation = { start() {}, stop() {} };
export const ActivityIndicator = "ActivityIndicator", ScrollView = "ScrollView", Text = "Text", TextInput = "TextInput", View = "View";
export const Pressable = (props: any) => createElement("Pressable", { ...props, children: typeof props.children === "function" ? props.children({ pressed: false }) : props.children });
export const Image = Object.assign(() => null, { getSize: async (_uri: string): Promise<{ height: number; width: number }> => ({ height: 1, width: 1 }) });
export const Animated = { View: "View", Value, loop: () => animation, timing: () => animation };
export const Appearance = { addChangeListener: () => ({ remove() {} }), getColorScheme: () => "light" };
export const AppRegistry = { rootWrapper: undefined as Function | undefined, setWrapperComponentProvider(provider: Function) { AppRegistry.rootWrapper = provider; } };
export const Easing = {};
export const PanResponder = { create: () => ({ panHandlers: {} }) };
export const Platform = { OS: "windows" };
export const StyleSheet = { absoluteFill: {}, create: (styles: unknown) => styles, flatten, hairlineWidth: 1 };
export const UIManager = { hasViewManagerConfig: () => true };
export const codegenNativeComponent = (name: string) => name;
