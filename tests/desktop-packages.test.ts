import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { desktopModules } from "../packages/config-plugin/desktop-packages.cjs";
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
