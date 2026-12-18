import { afterEach, expect, test, vi } from "vitest";
import { createRequire } from "node:module";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { toExpo } from "@legendapp/spark-desktop-config/config.cjs";

const require = createRequire(import.meta.url);
const { entries, analyzeEntryGraph, selectAppEntry, appEntryPlan } = require("../packages/cli/src/app-entry-selection.cjs");
const { withDesktop } = require("../packages/cli/src/metro.cjs");
const root = path.resolve("/project");
const file = (name: string) => path.join(root, name);
const expoConstants = file("node_modules/expo-constants/build/Constants.js");

// Metro's graph shape: modules keyed by absolute path, each with resolved dependencies.
function graph(edges: Record<string, string[]>) {
  return { dependencies: new Map(Object.entries(edges).map(([from, to]) => [from, { dependencies: new Map(to.map((target, index) => [String(index), { absolutePath: target }])) }])) };
}

const temporary: string[] = [];
afterEach(() => { for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true }); delete process.env.SPARK_APP_ENTRY_GRAPH; });
function project(config?: object) {
  const directory = mkdtempSync(path.join(os.tmpdir(), "spark-app-entry-"));
  temporary.push(directory);
  if (config) writeFileSync(path.join(directory, "desktop.config.json"), JSON.stringify(config));
  return directory;
}

test("indirect imports reach Expo through the shortest chain, and traversal stops at Expo packages", () => {
  const result = analyzeEntryGraph(file("index.ts"), graph({
    [file("index.ts")]: [entries.direct, file("App.tsx")],
    [entries.direct]: [file("node_modules/react-native/index.js")],
    [file("App.tsx")]: [file("src/info.ts"), file("src/other.ts")],
    [file("src/info.ts")]: [expoConstants],
    [file("src/other.ts")]: [expoConstants],
    [expoConstants]: [file("node_modules/expo-modules-core/src/index.ts")],
  }), root);
  expect(result).toEqual({ captured: true, entry: "index.ts", managed: true, expo: [
    { package: "expo-constants", chain: ["index.ts", "App.tsx", "src/info.ts", "node_modules/expo-constants/build/Constants.js"] },
  ] });
});

test("pre-modules, unresolved optional imports, Spark shims and app sources named like Expo are not Expo usage", () => {
  // Polyfills such as expo/virtual/streams.js and the winter runtime are serializer
  // pre-modules: they are not dependencies of the entry, so the graph omits them.
  const shim = file("node_modules/@legendapp/spark-expo-compat/src/clipboard.ts");
  const result = analyzeEntryGraph(file("index.ts"), { dependencies: new Map([
    [file("index.ts"), { dependencies: new Map<string, { absolutePath?: string }>([["a", { absolutePath: file("expo-app/App.tsx") }], ["b", {}], ["c", { absolutePath: "\0polyfill:environment-variables" }]]) }],
    [file("expo-app/App.tsx"), { dependencies: new Map([["a", { absolutePath: shim }]]) }],
    [shim, { dependencies: new Map([["a", { absolutePath: file("node_modules/@legendapp/spark-clipboard/src/index.ts") }]]) }],
  ]) }, root);
  expect(result).toMatchObject({ captured: true, managed: false, expo: [] });
  expect(analyzeEntryGraph(file("missing.ts"), graph({}), root)).toEqual({ captured: false });
});

test("dynamic import helpers and the direct entry prelude do not mask application imports", () => {
  const winter = file("node_modules/expo/src/winter/index.ts");
  const helper = file("node_modules/expo/internal/async-require-module.js");
  const analyze = (...imports: string[]) => analyzeEntryGraph(file("index.ts"), graph({
    [file("index.ts")]: [entries.direct, file("App.tsx")],
    [entries.direct]: [winter],
    [file("App.tsx")]: [helper, file("lazy.ts")],
    [file("lazy.ts")]: imports,
  }), root);
  expect(selectAppEntry("auto", analyze()).entry).toBe("direct");
  expect(selectAppEntry("auto", analyze(winter)).entry).toBe("expo");
  expect(() => selectAppEntry(false, analyze(expoConstants))).toThrow("lazy.ts -> node_modules/expo-constants");
});

test("lazy imports and Expo entries count, scoped packages included", () => {
  const router = file("node_modules/expo-router/entry.js");
  expect(analyzeEntryGraph(router, graph({ [router]: [] }), root).expo).toEqual([{ package: "expo-router", chain: ["node_modules/expo-router/entry.js"] }]);
  const scoped = file("node_modules/.pnpm/@expo+vector-icons@1/node_modules/@expo/vector-icons/index.js");
  expect(analyzeEntryGraph(file("index.ts"), graph({ [file("index.ts")]: [scoped] }), root).expo[0].package).toBe("@expo/vector-icons");
});

test("selection policy: auto, forced Expo, strict opt-out and an uncaptured graph", () => {
  const clean = { captured: true, entry: "index.ts", managed: true, expo: [] };
  const reached = { ...clean, expo: [{ package: "expo-constants", chain: ["index.ts", "App.tsx", "node_modules/expo-constants/build/Constants.js"] }] };
  expect(selectAppEntry(undefined, clean)).toMatchObject({ entry: "direct", expoModules: "auto", managed: true, reason: "no Expo package is reachable from the app entry" });
  expect(selectAppEntry("auto", reached)).toMatchObject({ entry: "expo", reason: "expo-constants is reachable: index.ts -> App.tsx -> node_modules/expo-constants/build/Constants.js" });
  expect(selectAppEntry(true, clean)).toMatchObject({ entry: "expo", expoModules: true, reason: "macos.expoModules is true" });
  expect(selectAppEntry(false, clean)).toMatchObject({ entry: "direct", expoModules: false });
  expect(() => selectAppEntry(false, reached)).toThrow(/macos\.expoModules is false, but the production JavaScript reaches an Expo package:\n  expo-constants: index\.ts -> App\.tsx -> node_modules\/expo-constants\/build\/Constants\.js\nFix: remove those imports, or set macos\.expoModules to "auto"/);
  expect(() => selectAppEntry(false, { ...reached, managed: false })).toThrow("instead of Expo's registerRootComponent");
  expect(selectAppEntry("auto", undefined)).toMatchObject({ entry: "expo", managed: false, reason: "the production graph was not captured; Expo registration is kept" });
  expect(() => selectAppEntry(false, { captured: false })).toThrow("production graph was not captured");
  expect(() => selectAppEntry("yes", clean)).toThrow('macos.expoModules must be "auto", true or false');
});

test("macos.expoModules is validated with the desktop configuration", () => {
  const base = { name: "Demo", projectId: "demo", version: "1.0.0", macos: { bundleIdentifier: "com.example.demo" } };
  for (const expoModules of ["auto", true, false]) expect(toExpo({ ...base, macos: { ...base.macos, expoModules } }).expo.macos?.expoModules).toBe(expoModules);
  expect(() => toExpo({ ...base, macos: { ...base.macos, expoModules: "never" } })).toThrow('macos.expoModules must be "auto", true or false');
});

test("the entry plan: discovery is direct, production follows analysis, development follows configuration", () => {
  const directory = project({ macos: { bundleIdentifier: "com.example.demo" } });
  const sources = path.join(directory, "sources.json");
  expect(appEntryPlan(directory, {})).toBe("expo");
  expect(appEntryPlan(directory, { SPARK_RUNTIME_DISCOVERY: "1" })).toBe("direct");
  expect(appEntryPlan(directory, { SPARK_APP_ENTRY_GRAPH: path.join(directory, "graph.json") })).toBe("direct");
  writeFileSync(sources, JSON.stringify({ enabled: false, roots: [], appEntry: "direct" }));
  expect(appEntryPlan(directory, { SPARK_RUNTIME_SOURCES: sources })).toBe("direct");
  // Sources written by customization or older analysis carry no selection.
  writeFileSync(sources, JSON.stringify({ enabled: false, roots: [] }));
  expect(appEntryPlan(directory, { SPARK_RUNTIME_SOURCES: sources })).toBe("expo");
  expect(appEntryPlan(project({ macos: { bundleIdentifier: "com.example.demo", expoModules: false } }), {})).toBe("direct");
  expect(appEntryPlan(path.join(directory, "missing"), {})).toBe("expo");
});

// The runtimes path is covered by the real Metro bundles in docs/runtimes.md#app-entry.
test("withDesktop({ runtimes: false }) resolves the managed entry, selecting only on macOS", () => {
  const directory = project({ macos: { bundleIdentifier: "com.example.demo", expoModules: false } });
  const fallback = vi.fn(() => ({ type: "sourceFile", filePath: "other" }));
  const { resolver } = withDesktop({ projectRoot: directory }, { runtimes: false });
  const context = { originModulePath: path.join(directory, "index.ts"), resolveRequest: fallback };
  expect(resolver.resolveRequest(context, "@legendapp/spark/app-entry", "macos")).toEqual({ type: "sourceFile", filePath: entries.direct });
  expect(resolver.resolveRequest(context, "@legendapp/spark/app-entry", "windows")).toEqual({ type: "sourceFile", filePath: entries.expo });
  expect(resolver.resolveRequest(context, "@legendapp/spark/app-entry", "ios")).toEqual({ type: "sourceFile", filePath: entries.expo });
  expect(resolver.resolveRequest(context, "./App", "macos")).toEqual({ type: "sourceFile", filePath: "other" });
});

test("the discovery serializer records the graph and delegates to the configured serializer", async () => {
  const directory = project();
  const output = path.join(directory, "analysis/graph.json");
  process.env.SPARK_APP_ENTRY_GRAPH = output;
  const customSerializer = vi.fn(async () => ({ code: "bundle", map: "{}" }));
  const { serializer } = withDesktop({ projectRoot: directory, serializer: { customSerializer } }, { runtimes: false });
  const entry = path.join(directory, "index.ts");
  const modules = graph({ [entry]: [path.join(directory, "node_modules/expo/src/Expo.ts")] });
  expect(await serializer.customSerializer(entry, [], modules, { option: true })).toEqual({ code: "bundle", map: "{}" });
  expect(customSerializer).toHaveBeenCalledWith(entry, [], modules, { option: true });
  expect(JSON.parse(readFileSync(output, "utf8"))).toMatchObject({ captured: true, entry: "index.ts", expo: [{ package: "expo" }] });
});

test("without withDesktop the package entry is Expo's registration", () => {
  expect(require("../packages/desktop/app-entry.cjs")).toBe(require("../packages/cli/dist/app-entry.cjs"));
  expect(typeof require("../packages/cli/dist/app-entry.cjs").registerApp).toBe("function");
});

test("the registrations validate the function, skip secondary runtimes and reject a missing component", () => {
  const { assertLoader, isSecondaryRuntime, rootComponent } = require("../packages/cli/src/app-entry-root.cjs");
  expect(() => assertLoader(function App() {})).not.toThrow();
  expect(() => assertLoader({ default: () => null })).toThrow("registerApp expects a function");
  expect(isSecondaryRuntime()).toBe(false);
  (globalThis as any).__THREADED_RUNTIME_ENV__ = { runtimeName: "worker" };
  try { expect(isSecondaryRuntime()).toBe(true); } finally { delete (globalThis as any).__THREADED_RUNTIME_ENV__; }
  const App = () => null;
  expect(rootComponent(App)).toBe(App);
  expect(() => rootComponent(undefined)).toThrow("registerApp's function returned undefined");
});
