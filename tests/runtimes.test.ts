import { expect, test, vi } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { selection, type NativePackage } from "../packages/cli/src/project.ts";
const { runtimePlan, withDesktop } = require("../packages/cli/src/metro.cjs");

test("macOS discovery and the selected production plan bypass only Nitro’s optional Worklets adapter", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "spark-nitro-"));
  try {
    const sources = path.join(root, "sources.json");
    const adapter = "./worklets/installWorkletsSupport";
    const resolve = () => {
      const { resolver } = withDesktop({ projectRoot: root }, { runtimes: false });
      return (from: string, name = adapter, platform = "macos") => resolver.resolveRequest({
        originModulePath: path.join(root, "node_modules", from),
        resolveRequest: () => "original",
      }, name, platform);
    };
    const nitro = "react-native-nitro-modules/src/index.ts";
    expect(resolve()(nitro)).toBe("original");
    vi.stubEnv("SPARK_PROBE_WORKLETS", "1");
    expect(resolve()(nitro).type).toBe("sourceFile");
    expect(resolve()(nitro, "react-native-worklets")).toBe("original");
    vi.unstubAllEnvs();
    vi.stubEnv("SPARK_RUNTIME_SOURCES", sources);
    writeFileSync(sources, JSON.stringify({ enabled: false, roots: [], excludeWorklets: false }));
    expect(resolve()(nitro)).toBe("original");
    writeFileSync(sources, JSON.stringify({ enabled: false, roots: [], excludeWorklets: true }));
    const production = resolve();
    for (const entry of [nitro, "react-native-nitro-modules/lib/module/index.js", "react-native-nitro-modules/lib/commonjs/index.js"]) {
      const result = production(entry);
      expect(result.type).toBe("sourceFile");
      expect(require(result.filePath).installWorkletsSupport()).toBeUndefined();
    }
    expect(production(nitro, adapter, "ios")).toBe("original");
    expect(production("other/src/index.ts")).toBe("original");
    expect(production("react-native-reanimated/src/index.ts", "react-native-worklets")).toBe("original");
    expect(production(nitro, "react-native-worklets")).toBe("original");
  } finally {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  }
});

test("production prunes Runtimes and Nitro, retaining Nitro for other native consumers", () => {
  const pkg = (name: string, deps = {}, sdk = true): NativePackage => ({ name, sdk, root: name, requires: [], signature: name, json: { dependencies: deps } });
  const core = pkg("@react-native-runtimes/core", { "react-native-nitro-modules": "0.37.0" });
  const nitro = pkg("react-native-nitro-modules");
  expect(selection([core, nitro], new Set()).included).toEqual([]);
  expect(selection([core, nitro], new Set([core.name])).included).toEqual([core, nitro]);
  const camera = pkg("camera", { [nitro.name]: "0.37.0" }, false);
  expect(selection([core, nitro, camera], new Set()).included).toEqual([nitro, camera]);
});
test("production registry uses the discovered graph, independent of installed packages and leftover task files", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "spark-runtimes-plan-"));
  try {
    mkdirSync(path.join(root, "src")); writeFileSync(path.join(root, "tasks.ts"), "unused task");
    writeFileSync(path.join(root, "metro.config.js"), "config");
    expect(runtimePlan(root, { SPARK_RUNTIME_DISCOVERY: "1" })).toEqual({ enabled: false, roots: [] });
    const sources = path.join(root, "sources.json");
    writeFileSync(sources, JSON.stringify({ enabled: false, roots: [] }));
    expect(runtimePlan(root, { SPARK_RUNTIME_SOURCES: sources }).enabled).toBe(false);
    writeFileSync(sources, JSON.stringify({ enabled: true, roots: ["src/used.ts"] }));
    expect(runtimePlan(root, { SPARK_RUNTIME_SOURCES: sources }).roots).toEqual(["src/used.ts"]);
    expect(runtimePlan(root, {}).roots).toEqual(["tasks.ts", "src"]);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("SDK refresh upgrades the original starter pair and preserves custom entries", async () => {
  const { upgradeManagedEntry } = await import("../packages/cli/src/create.ts");
  const root = mkdtempSync(path.join(os.tmpdir(), "spark-runtimes-migration-"));
  const metro = `const { makeMetroConfig } = require("expo-desktop-metro-config");
const { gate } = require("@legendapp/spark-cli/src/metro-gate.cjs");
const config = makeMetroConfig(__dirname);
config.server = { ...config.server, enhanceMiddleware: (middleware) => gate(__dirname, middleware) };
module.exports = config;
`;
  const entry = 'import { registerRootComponent } from "expo";\nimport App from "./App";\nregisterRootComponent(App);\n';
  try {
    writeFileSync(path.join(root, "metro.config.js"), metro);
    writeFileSync(path.join(root, "index.ts"), entry + "// User customization\n");
    upgradeManagedEntry(root);
    const { readFileSync } = await import("node:fs");
    expect(readFileSync(path.join(root, "metro.config.js"), "utf8")).toBe(metro);
    expect(readFileSync(path.join(root, "index.ts"), "utf8")).toContain("User customization");
    writeFileSync(path.join(root, "index.ts"), entry);
    upgradeManagedEntry(root);
    expect(readFileSync(path.join(root, "metro.config.js"), "utf8")).toContain("withDesktop");
    expect(readFileSync(path.join(root, "index.ts"), "utf8")).toContain("@legendapp/spark/app-entry");
  } finally { rmSync(root, { recursive: true, force: true }); }
});
