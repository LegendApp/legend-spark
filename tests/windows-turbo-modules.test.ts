import { expect, test, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const source = path.resolve("packages/cli/src/windows-turbo-modules.cjs");
const modules: Record<string, object> = {};
const registry = {
  get: (name: string) => modules[name] ?? null,
  getEnforcing: (name: string) => { if (!modules[name]) throw new Error(`'${name}' could not be found`); return modules[name]; },
};
const api: Record<"get" | "getEnforcing", (name: string) => any> = {} as any;
new Function("require", "exports", readFileSync(source, "utf8"))(() => registry, api);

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

test("Metro uses it in place of React Native Windows' registry, on Windows only", () => {
  const { withDesktop } = createRequire(import.meta.url)("../packages/cli/src/metro.cjs");
  const root = path.resolve("tests/fixtures"), original = { type: "sourceFile", filePath: "/app/node_modules/react-native-windows/Libraries/TurboModule/TurboModuleRegistry.js" };
  const upstream = vi.fn((_context: unknown, name: string) => name.endsWith("TurboModuleRegistry") ? original : { type: "sourceFile", filePath: `/app/${name}` });
  const { resolver } = withDesktop({ projectRoot: root }, { runtimes: false });
  const resolve = (name: string, platform: string) => resolver.resolveRequest({ originModulePath: "/app/index.js", resolveRequest: upstream }, name, platform);
  expect(resolve("../TurboModule/TurboModuleRegistry", "macos")).toBe(original);
  expect(resolve("../TurboModule/TurboModuleRegistry", "windows").filePath).toBe(source);
  expect(resolve("@legendapp/spark/react-native-windows/Libraries/TurboModule/TurboModuleRegistry", "windows")).toBe(original);
  expect(resolve("./App", "windows").filePath).toBe("/app/./App");
});
