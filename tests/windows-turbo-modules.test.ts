import { expect, test, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { applyPatch, parsePatch, reversePatch } from "diff";

// Run the real registry whether native preparation has already patched this install or not.
const require = createRequire(import.meta.url);
const file = "Libraries/TurboModule/TurboModuleRegistry.js";
const source = readFileSync(path.resolve("node_modules/react-native-windows", file), "utf8");
const patch = parsePatch(readFileSync("patches/fixes/react-native-windows@0.83.2.patch", "utf8")).find(p => p.newFileName === `b/${file}`)!;
const original = applyPatch(source, reversePatch(patch)) || source;
const patched = applyPatch(original, patch);
if (!patched) throw new Error("Cannot patch the installed React Native Windows registry");
const { code } = require("@babel/core").transformSync(patched, {
  babelrc: false, configFile: false, presets: [require.resolve("@react-native/babel-preset")],
});
const modules: Record<string, object> = {};
const legacy: Record<string, object> = {};
const api: Record<"get" | "getEnforcing", (name: string) => any> = {} as any;
new Function("require", "exports", "global", code)(
  (name: string) => name === "../BatchedBridge/NativeModules" ? { default: legacy } : require(name),
  api, { __turboModuleProxy: (name: string) => modules[name] },
);

// As React Native makes it: an empty object, whose prototype gives a new function for every read.
function add(name: string, members: Record<string, unknown>) {
  const reads: string[] = [];
  const native = new Proxy({}, {
    get: (_target, key) => {
      reads.push(String(key));
      const value = members[key as string];
      return typeof value === "function" ? (...args: unknown[]) => value(...args) : value;
    },
    getOwnPropertyDescriptor: (_target, key) => key in members ? { configurable: true, enumerable: true, value: undefined } : undefined,
    ownKeys: () => Object.keys(members),
  });
  modules[name] = Object.create(native);
  return reads;
}

test("a rejection becomes an Error with the native message, code and details, and a stack", async () => {
  const data = { code: "E_LOCKED", message: "The file is in use", name: "SaveError", nativeStackWindows: ["save.cpp:7"], userInfo: { path: "C:/a.md" } };
  const real = new TypeError("Already one");
  add("Files", { save: () => Promise.reject(data), check: () => Promise.reject(real), text: () => Promise.reject("plain"), read: async (file: string) => `text of ${file}` });
  const files = api.getEnforcing("Files"), error = await files.save().catch((reason: unknown) => reason);
  expect(error).toBeInstanceOf(Error);
  expect(error).toMatchObject(data);
  expect(String(error)).toBe("SaveError: The file is in use");
  expect(error.stack).toContain("The file is in use");
  expect(await files.check().catch((reason: unknown) => reason)).toBe(real);
  expect(await files.text().catch((reason: unknown) => reason)).toBe("plain");
  expect(await files.read("a.md")).toBe("text of a.md");
});

test("modules stay the same object, and everything but rejections stays as it was", () => {
  const failure = new Error("Not on this thread");
  const reads = add("Shell", { join: (...parts: string[]) => parts.join("/"), nothing: () => null, stop: () => { throw failure; }, version: 3 });
  const shell = api.getEnforcing("Shell");
  expect(shell).toBe(modules.Shell);
  expect(reads).toEqual([]);
  expect(shell.join).toBe(api.get("Shell").join);
  expect(reads).toEqual(["join"]);
  expect(shell.join("a", "b", "c")).toBe("a/b/c");
  expect(shell.nothing()).toBeNull();
  expect(() => shell.stop()).toThrow(failure);
  expect(shell.version).toBe(3);
  expect("missing" in shell).toBe(false);
  shell.nothing = () => 7;
  expect(shell.nothing()).toBe(7);
  expect(api.get("Nowhere")).toBeNull();
  expect(() => api.getEnforcing("Nowhere")).toThrow("could not be found");
});

test("legacy modules also preserve native error details", async () => {
  add("Legacy", { read: () => Promise.reject({ message: "Missing", code: "ENOENT" }) });
  legacy.Legacy = modules.Legacy;
  delete modules.Legacy;
  await expect(api.get("Legacy").read()).rejects.toThrow("Missing");
  await expect(api.getEnforcing("Legacy").read()).rejects.toMatchObject({ code: "ENOENT" });
});

test("Metro keeps the original registry on every platform", () => {
  const { withDesktop } = require("../packages/cli/src/metro.cjs");
  const root = path.resolve("tests/fixtures"), original = { type: "sourceFile", filePath: "/app/node_modules/react-native-windows/Libraries/TurboModule/TurboModuleRegistry.js" };
  const upstream = vi.fn((_context: unknown, name: string) => name.endsWith("TurboModuleRegistry") ? original : { type: "sourceFile", filePath: `/app/${name}` });
  const { resolver } = withDesktop({ projectRoot: root }, { runtimes: false });
  const resolve = (name: string, platform: string) => resolver.resolveRequest({ originModulePath: "/app/index.js", resolveRequest: upstream }, name, platform);
  expect(resolve("../TurboModule/TurboModuleRegistry", "macos")).toBe(original);
  expect(resolve("../TurboModule/TurboModuleRegistry", "windows")).toBe(original);
  expect(resolve("@legendapp/spark/react-native-windows/Libraries/TurboModule/TurboModuleRegistry", "windows")).toBe(original);
  expect(resolve("./App", "windows").filePath).toBe("/app/./App");
});
