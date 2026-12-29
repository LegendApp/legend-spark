import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { compileModsAsync, type ExportedConfig } from "@expo/config-plugins";

const require = createRequire(import.meta.url);
const withSpark = require("../packages/config-plugin/app.plugin.cjs") as (config: ExportedConfig) => ExportedConfig;
let root: string;
const file = (name: string) => path.join(root, "ios/HelloWorld", name);
const prebuild = (infoPlist?: Record<string, unknown>) => compileModsAsync(withSpark({ name: "HelloWorld", slug: "hello", platforms: ["ios"], ios: { bundleIdentifier: "com.example.hello", infoPlist } } as ExportedConfig), { projectRoot: root, platforms: ["ios"] });

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "spark-ios-scene-"));
  execFileSync("tar", ["xzf", path.join(path.dirname(require.resolve("expo/package.json")), "template.tgz"), "-C", root, "--strip-components=1"]);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

test("Expo's iOS template starts React Native from a scene, once", async () => {
  await prebuild(); await prebuild();
  const source = readFileSync(file("AppDelegate.swift"), "utf8");
  expect(source.match(/class SparkSceneDelegate/g)).toHaveLength(1);
  expect(source.match(/startReactNative\(/g)).toHaveLength(1);
  expect(source).not.toContain("UIScreen.main.bounds");
  expect(readFileSync(file("Info.plist"), "utf8")).toMatch(/UISceneDelegateClassName<\/key>\s*<string>SparkSceneDelegate</);
});

test("an app's own scene setup is left alone, and an unknown app delegate says what to do", async () => {
  const source = readFileSync(file("AppDelegate.swift"), "utf8");
  await prebuild({ UIApplicationSceneManifest: { UIApplicationSupportsMultipleScenes: true } });
  expect(readFileSync(file("AppDelegate.swift"), "utf8")).toBe(source);
  writeFileSync(file("AppDelegate.swift"), source.replace("factory.startReactNative(", "start("));
  await expect(prebuild()).rejects.toThrow("UIApplicationSceneManifest");
});

test("custom startup arguments survive a rejected scene migration", async () => {
  const custom = readFileSync(file("AppDelegate.swift"), "utf8").replace('withModuleName: "main"', 'withModuleName: "custom"');
  writeFileSync(file("AppDelegate.swift"), custom);
  await expect(prebuild()).rejects.toThrow("UIApplicationSceneManifest");
  expect(readFileSync(file("AppDelegate.swift"), "utf8")).toBe(custom);
});
