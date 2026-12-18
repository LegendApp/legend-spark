import { afterEach, expect, test } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { expoNativePlan, keepExpoNative } from "../packages/cli/src/expo-native-modules.ts";

const temporary: string[] = [];
afterEach(() => { for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true }); });

function packages(definitions: Record<string, { json?: object; files?: Record<string, string> }>) {
  const root = mkdtempSync(path.join(os.tmpdir(), "spark-expo-native-"));
  temporary.push(root);
  return Object.entries(definitions).map(([name, { json = {}, files = {} }]) => {
    const directory = path.join(root, name);
    mkdirSync(directory, { recursive: true });
    for (const [file, contents] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(directory, file)), { recursive: true });
      writeFileSync(path.join(directory, file), contents);
    }
    return { name, root: directory, json: { name, ...json } };
  });
}
const expoModule = (platforms: string[] = ["apple", "android"], pod?: string) => ({
  files: { "expo-module.config.json": JSON.stringify({ platforms }), ...(pod ? { [`ios/${pod}.podspec`]: "" } : {}) },
});
const direct = { managed: true, entry: "direct", expoModules: false };

test.each(["auto", false])("direct registration with macos.expoModules %s omits unused Apple Expo modules", expoModules => {
  const included = packages({
    "expo": expoModule(["apple", "android"]),
    "expo-modules-core": { files: { "expo-module.config.json": "{}", "ExpoModulesCore.podspec": "" } },
    "expo-constants": expoModule(["apple"], "EXConstants"),
    "expo-android-only": expoModule(["android"]),
    // Codegen-only packages without expo-module.config.json stay with React Native autolinking.
    "expo-desktop-stubs": { json: { codegenConfig: { name: "Stubs" } } },
    "react-native-webview": { files: { "react-native-webview.podspec": "s.dependency 'React-Core'\ninstall_modules_dependencies(s)" } },
    // An optional peer does not need Expo.
    "with-optional-peer": { json: { peerDependencies: { "expo-constants": "*" }, peerDependenciesMeta: { "expo-constants": { optional: true } } } },
  });
  expect(expoNativePlan({ mode: "release", appEntry: { ...direct, expoModules }, included, include: [] })).toEqual({
    omitted: ["expo", "expo-constants", "expo-modules-core"],
    reason: "the managed entry registers directly and no retained package requires Expo",
  });
});

test("other builds, modes and registrations keep Expo native modules", () => {
  const included = packages({ "expo": expoModule() });
  for (const mode of ["dev", "go", "preview"])
    expect(expoNativePlan({ mode, appEntry: direct, included, include: [] })).toBe(keepExpoNative);
  for (const appEntry of [undefined, { managed: true, entry: "expo", expoModules: "auto" }, { managed: true, entry: "expo", expoModules: true }])
    expect(expoNativePlan({ mode: "release", appEntry, included, include: [] }).omitted).toEqual([]);
  expect(expoNativePlan({ mode: "release", appEntry: direct, included: packages({ "react-native": {} }), include: [] }))
    .toEqual({ omitted: [], reason: "no Expo native module is installed" });
});

test("explicit includes and retained packages that need Expo keep every Expo native module", () => {
  const expo = packages({ "expo": expoModule(), "expo-modules-core": expoModule(["apple"], "ExpoModulesCore"), "expo-font": expoModule(["apple"], "ExpoFont") });
  const plan = (extra: Parameters<typeof packages>[0], include: string[] = []) =>
    expoNativePlan({ mode: "release", appEntry: direct, included: [...expo, ...packages(extra)], include });
  expect(plan({ "my-local-module": expoModule() }).omitted).toEqual([]);
  expect(expoNativePlan({ mode: "release", appEntry: { ...direct, managed: false }, included: expo, include: [] }).omitted).toEqual([]);
  expect(expoNativePlan({ mode: "release", appEntry: direct, included: expo, include: [], customize: true }).omitted).toEqual([]);
  expect(plan({}, ["expo-font"])).toEqual({ omitted: [], reason: "expo-font is an explicit native include" });
  expect(plan({ "uses-font": { json: { dependencies: { "expo-font": "*" } } } }).reason).toBe("uses-font requires expo-font");
  expect(plan({ "peer": { json: { peerDependencies: { "expo": "*" } } } }).reason).toBe("peer requires expo");
  expect(plan({ "declared": { json: { spark: { requires: ["expo-modules-core"] } } } }).reason).toBe("declared requires expo-modules-core");
  expect(plan({ "native": { files: { "ios/Native.podspec": "s.dependency \"ExpoModulesCore\"" } } }))
    .toEqual({ omitted: [], reason: "native (Native.podspec) depends on the ExpoModulesCore pod" });
  // A pod named only by an installed Expo package's podspec.
  expect(plan({ "fonts": { files: { "fonts.podspec": "s.dependency 'ExpoFont/Core', '~> 55'" } } }).reason)
    .toBe("fonts (fonts.podspec) depends on the ExpoFont pod");
});
