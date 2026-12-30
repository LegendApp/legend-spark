import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { autolinkingRoot, desktopModules, desktopSearchPath } from "../packages/config-plugin/desktop-packages.cjs";
import { prepareNativePatches } from "../packages/config-plugin/native-patches.cjs";

const { withDesktop } = createRequire(import.meta.url)("../packages/cli/src/metro.cjs");
let root: string, source: string;
const patch = (file: string) => `--- a/${file}\n+++ b/${file}\n@@ -1 +1 @@\n-original\n+desktop\n`;

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "spark-desktop-")));
  source = path.join(root, "node_modules/example");
  const sdk = path.join(root, "node_modules/@legendapp/spark");
  for (const dir of [source, sdk, path.join(root, "patches")]) mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(root, "package.json"), JSON.stringify({ dependencies: { "@legendapp/spark": "1", example: "1" } }));
  writeFileSync(path.join(sdk, "package.json"), JSON.stringify({ name: "@legendapp/spark", version: "1.0.0" }));
  writeFileSync(path.join(source, "package.json"), JSON.stringify({ name: "example", version: "1.0.0" }));
  writeFileSync(path.join(source, "index.js"), "original\n");
  writeFileSync(path.join(root, "patches/example@1.0.0.patch"), patch("index.js"));
  vi.stubEnv("SPARK_PLATFORM", "macos");
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

test("one Metro server resolves desktop copies per request and leaves mobile and web on the installed file", () => {
  for (const platform of ["macos", "windows"]) {
    process.env.SPARK_PLATFORM = platform;
    prepareNativePatches(root);
  }
  const original = path.join(source, "index.js");
  let filePath = original;
  const { resolver } = withDesktop({ projectRoot: root, resolver: { resolveRequest: () => ({ type: "sourceFile", filePath }) } }, { runtimes: false });
  for (const platform of ["ios", "macos", "android", "windows", "web", "ios"]) {
    const desktop = ["macos", "windows"].includes(platform);
    const result = resolver.resolveRequest({ originModulePath: path.join(root, "App.js") }, "example", platform);
    expect(result.filePath).toBe(desktop ? path.join(desktopModules(root, platform), "example/index.js") : original);
    expect(readFileSync(result.filePath, "utf8")).toBe(desktop ? "desktop\n" : "original\n");
    filePath = result.filePath;
  }
  expect(existsSync(path.join(source, ".spark-app.patch"))).toBe(false);
});

test("a patch cannot follow a directory link into a shared package", () => {
  const shared = path.join(root, "node_modules/shared");
  mkdirSync(shared);
  writeFileSync(path.join(shared, "index.js"), "original\n");
  symlinkSync(shared, path.join(source, "linked"), "junction");
  writeFileSync(path.join(root, "patches/example@1.0.0.patch"), patch("linked/index.js"));
  expect(() => prepareNativePatches(root)).toThrow("Invalid native patch target");
  expect(readFileSync(path.join(shared, "index.js"), "utf8")).toBe("original\n");
});

test("nested edits, additions and deletions refresh a linked desktop dependency", () => {
  const workspace = path.join(root, "library");
  renameSync(source, workspace);
  symlinkSync(workspace, source, "junction");
  mkdirSync(path.join(workspace, "src"));
  const file = path.join(workspace, "src/view.js");
  const copy = path.join(desktopModules(root), "example/src/view.js");
  for (const text of ["first", "other", undefined, "again"]) {
    if (text) writeFileSync(file, text);
    else rmSync(file);
    prepareNativePatches(root);
    expect(existsSync(copy) ? readFileSync(copy, "utf8") : undefined).toBe(text);
    expect(readFileSync(path.join(source, "index.js"), "utf8")).toBe("original\n");
    expect(readFileSync(path.join(desktopModules(root), "example/index.js"), "utf8")).toBe("desktop\n");
  }
});

test("unchanged desktop copies are reused and a same-version reinstall replaces them", () => {
  prepareNativePatches(root);
  const copy = path.join(desktopModules(root), "example");
  const generated = path.join(copy, "generated.txt");
  writeFileSync(generated, "desktop only");
  prepareNativePatches(root);
  expect(existsSync(generated)).toBe(true);
  renameSync(source, path.join(root, "old"));
  mkdirSync(source);
  for (const file of ["package.json", "index.js"]) writeFileSync(path.join(source, file), readFileSync(path.join(root, "old", file)));
  prepareNativePatches(root);
  expect(existsSync(generated)).toBe(false);
  expect(readFileSync(path.join(copy, "index.js"), "utf8")).toBe("desktop\n");
});

test("replacing just the installed manifest refreshes nested sources", () => {
  const dir = path.join(source, "src");
  mkdirSync(dir);
  const file = path.join(dir, "entry.js");
  writeFileSync(file, "before");
  prepareNativePatches(root);
  writeFileSync(file, "after");
  const manifest = path.join(source, "package.json");
  writeFileSync(manifest, readFileSync(manifest, "utf8") + "\n");
  prepareNativePatches(root);
  expect(readFileSync(path.join(desktopModules(root), "example/src/entry.js"), "utf8")).toBe("after");
});

test("a warm isolated install skips directory walks after resolving the store link", () => {
  const store = path.join(root, "node_modules/.pnpm/example@1.0.0/node_modules/example");
  mkdirSync(path.dirname(store), { recursive: true });
  renameSync(source, store);
  symlinkSync(store, source, "junction");
  prepareNativePatches(root);
  const fs = createRequire(import.meta.url)("node:fs") as typeof import("node:fs");
  const reads = vi.spyOn(fs, "readdirSync");
  try {
    prepareNativePatches(root);
    expect(reads.mock.calls.some(([dir]) => String(dir) === store)).toBe(false);
    expect(readFileSync(path.join(desktopModules(root), "example/index.js"), "utf8")).toBe("desktop\n");
  } finally {
    reads.mockRestore();
  }
});

test("Expo autolinks desktop pods ahead of direct dependencies hoisted above the app", async () => {
  const { execFileSync } = await import("node:child_process");
  const app = path.join(root, "apps/editor");
  mkdirSync(app, { recursive: true });
  const copy = path.join(desktopModules(app, "macos"), "example");
  mkdirSync(copy, { recursive: true });
  for (const dir of [source, copy]) {
    writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "example", version: "1.0.0" }));
    writeFileSync(path.join(dir, "Example.podspec"), "");
  }
  writeFileSync(path.join(app, "package.json"), JSON.stringify({ dependencies: { example: "1.0.0" } }));
  const search = desktopSearchPath(app, "macos");
  const dependencies = { example: { root: autolinkingRoot(search, { name: "example", root: copy }) } };
  writeFileSync(path.join(app, "react-native.config.js"), "module.exports = " + JSON.stringify({ dependencies }));
  const cli = createRequire(import.meta.url).resolve("expo-modules-autolinking/bin/expo-modules-autolinking.js");
  const result = execFileSync("node", [cli, "react-native-config", search, "--json", "--platform", "ios"], { cwd: app, encoding: "utf8" });
  expect(JSON.parse(result).dependencies.example.platforms.ios.podspecPath).toBe(path.join(copy, "Example.podspec"));
});
