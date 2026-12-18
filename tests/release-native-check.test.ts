import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { analyze, build } from "../packages/cli/src/build.ts";
import { nativePackages, readJson, writeJson } from "../packages/cli/src/project.ts";

const commands = vi.hoisted(() => ({ run: vi.fn(), sources: [] as string[] }));
vi.mock("../packages/cli/src/commands.ts", () => ({ doctor: vi.fn(), binary: (_root: string, name: string) => name, run: commands.run }));
vi.mock("../packages/cli/src/native-patch-preflight.ts", () => ({ assertNativePatchPreflight: vi.fn() }));

let root: string;
const excluded = "@legendapp/spark-system";
const configure = (include: string[] = []) => writeJson(path.join(root, "desktop.config.json"), {
  name: "Fixture", projectId: "test.fixture", version: "1.0.0", platforms: ["macos"],
  macos: { bundleIdentifier: "test.fixture" }, include,
  expo: { autolinking: { exclude: [excluded] } },
});
const module = (name: string, metadata = {}) => writeJson(path.join(root, "node_modules", name, "package.json"), {
  name, version: "1.0.0", spark: { sdk: true, nativeModules: true }, ...metadata,
});
const report = () => readJson(path.join(root, ".spark/selection-report.json"));

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "spark-release-native-"));
  writeJson(path.join(root, "package.json"), { main: "index.ts", dependencies: { [excluded]: "1", feature: "1", dependency: "1" } });
  module(excluded);
  module("feature");
  module("dependency");
  configure();
  commands.sources = [];
  commands.run.mockReset();
  commands.run.mockImplementation(async (_root: string, argv: string[]) => {
    expect(argv).toContain("export:embed");
    writeFileSync(argv[argv.indexOf("--bundle-output") + 1]!, "bundle");
    writeFileSync(argv[argv.indexOf("--sourcemap-output") + 1]!, JSON.stringify({ sources: commands.sources }));
    return "";
  });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

test.each(["release", "preview"] as const)("%s rejects excluded bundled native modules before native compilation and writes their importer", async mode => {
  mkdirSync(path.join(root, "src"));
  writeFileSync(path.join(root, "src/ExportPanel.tsx"), 'import "@legendapp/spark/system";');
  commands.sources = [`node_modules/${excluded}/src/index.ts`, "src/ExportPanel.tsx"];
  await expect(build(root, mode)).rejects.toThrow("Release native-module check failed: 1 excluded native package is required.");
  expect(commands.run).toHaveBeenCalledTimes(2);
  expect(report().nativeCheck.violations).toEqual([{ name: excluded, reasons: ["used by the production bundle"], importedFrom: "src/ExportPanel.tsx" }]);
  expect(report().included).not.toContain(excluded);
});

test.each(["dependencies", "peerDependencies", "spark.requires"])("rejects excluded %s of a transitively included native package", async edge => {
  module("feature", { dependencies: { dependency: "1" } });
  module("dependency", edge === "spark.requires"
    ? { spark: { sdk: true, nativeModules: true, requires: [excluded] } }
    : { [edge]: { [excluded]: "1" } });
  commands.sources = ["node_modules/feature/src/index.ts"];
  await expect(analyze(root)).rejects.toThrow(`required by included dependency (${edge})`);
  expect(report().nativeCheck.violations).toEqual([{ name: excluded, reasons: [`required by included dependency (${edge})`] }]);
});

test.each(["modules/system/src/index.ts", "/modules/system/src/index.ts"])("recognizes linked native packages in source maps using %s", async source => {
  const linked = path.join(root, "modules/system");
  writeJson(path.join(linked, "package.json"), readJson(path.join(root, "node_modules", excluded, "package.json")));
  mkdirSync(path.join(linked, "src"));
  writeFileSync(path.join(linked, "src/index.ts"), "export const native = true;");
  rmSync(path.join(root, "node_modules", excluded), { recursive: true });
  symlinkSync(linked, path.join(root, "node_modules", excluded));
  commands.sources = [source];
  await expect(analyze(root)).rejects.toThrow("used by the production bundle");
  expect(report().nativeCheck.violations[0].name).toBe(excluded);
});

test("recognizes workspace packages in source maps relative to Metro's server root above the app", async () => {
  const app = path.join(root, "app");
  mkdirSync(app);
  renameSync(path.join(root, "desktop.config.json"), path.join(app, "desktop.config.json"));
  writeJson(path.join(app, "package.json"), { main: "index.ts" });
  const linked = path.join(root, "packages/system");
  mkdirSync(path.join(linked, "src"), { recursive: true });
  writeJson(path.join(linked, "package.json"), readJson(path.join(root, "node_modules", excluded, "package.json")));
  writeFileSync(path.join(linked, "src/index.ts"), "export const native = true;");
  rmSync(path.join(root, "node_modules", excluded), { recursive: true });
  symlinkSync(linked, path.join(root, "node_modules", excluded));
  commands.sources = ["/packages/system/src/index.ts"];
  await expect(analyze(app)).rejects.toThrow("used by the production bundle");
});

test("checks excluded native packages available only through the shared parent install", async () => {
  const app = path.join(root, "app");
  mkdirSync(app);
  renameSync(path.join(root, "desktop.config.json"), path.join(app, "desktop.config.json"));
  writeJson(path.join(app, "package.json"), { main: "index.ts", dependencies: { feature: "1" } });
  module(excluded, { dependencies: { dependency: "1" } });
  module("dependency", { spark: { nativeModules: true } });
  expect(nativePackages(app).map(pkg => pkg.name)).toEqual(["feature"]);
  expect(nativePackages(app, { applyExcludes: false }).map(pkg => pkg.name)).toEqual([excluded, "feature"]);
  commands.sources = [`../node_modules/${excluded}/src/index.ts`];
  await expect(analyze(app)).rejects.toThrow("used by the production bundle");
  expect(readJson(path.join(app, ".spark/selection-report.json")).nativeCheck.violations[0].name).toBe(excluded);
});

test("unused excluded packages pass and optional native edges do not fail the release check", async () => {
  module(excluded, { spark: { nativeModules: true } });
  module("feature", { dependencies: { [excluded]: "1" }, optionalDependencies: { [excluded]: "1" }, peerDependencies: { [excluded]: "1" }, peerDependenciesMeta: { [excluded]: { optional: true } } });
  commands.sources = ["node_modules/feature/src/index.ts"];
  expect((await analyze(root)).included.map(pkg => pkg.name)).toEqual(["feature"]);
  expect(report().nativeCheck).toEqual({ violations: [] });
});

test("an explicit native include conflicting with exclusions fails with a report", async () => {
  configure([excluded]);
  await expect(analyze(root)).rejects.toThrow("explicit native include");
  expect(report().nativeCheck.violations).toEqual([{ name: excluded, reasons: ["explicit native include"] }]);
});

const worklets = "react-native-worklets";
const runtimePlan = () => readJson(path.join(root, ".spark/analysis/runtime-sources.json"));

function installWorklets() {
  const file = path.join(root, "package.json");
  const pkg = readJson(file);
  pkg.dependencies[worklets] = "1";
  writeJson(file, pkg);
  module(worklets, { spark: { nativeModules: true } });
}

test("the default release omits unused Worklets and unused Expo pods together", async () => {
  installWorklets();
  module("feature", { spark: { nativeModules: true }, peerDependencies: { [worklets]: "*" }, peerDependenciesMeta: { [worklets]: { optional: true } } });
  const pkg = readJson(path.join(root, "package.json"));
  pkg.dependencies["expo-modules-core"] = "1";
  writeJson(path.join(root, "package.json"), pkg);
  module("expo-modules-core", { spark: { nativeModules: true } });
  writeJson(path.join(root, "node_modules/expo-modules-core/expo-module.config.json"), { platforms: ["apple"] });
  writeFileSync(path.join(root, "node_modules/expo-modules-core/ExpoModulesCore.podspec"),
    "if shouldEnableWorkletsIntegration\n  s.dependency 'RNWorklets'\nend\n");
  const run = commands.run.getMockImplementation()!;
  commands.run.mockImplementationOnce(async (cwd, args, options) => {
    expect(options.env.SPARK_PROBE_WORKLETS).toBe("1");
    writeJson(options.env.SPARK_APP_ENTRY_GRAPH, { captured: true, managed: true, expo: [] });
    return run(cwd, args, options);
  });
  const result = await analyze(root);
  expect(result.omitExpoModules).toBe(true);
  expect(report().appEntry.expoModules).toBe("auto");
  expect(report().included).toEqual(["feature"]);
  expect(report().excluded).toEqual(expect.arrayContaining([worklets, "expo-modules-core"]));
  expect(report().worklets.omitted).toBe(true);
  expect(runtimePlan().excludeWorklets).toBe(true);
  expect(commands.run).toHaveBeenCalledTimes(2);
});

test.each(["import", "include", "preview", "customize", "peer", "pod", "worker"])("retains Worklets and its adapter for %s", async reason => {
  installWorklets();
  if (reason === "import") commands.sources = ["node_modules/react-native-worklets/src/index.ts"];
  if (reason === "include") configure([worklets]);
  if (reason === "customize") {
    const file = path.join(root, "desktop.config.json");
    writeJson(file, { ...readJson(file), customize: { repository: "test/app", files: ["index.ts"] } });
  }
  if (reason === "peer") module("feature", { spark: { nativeModules: true }, peerDependencies: { [worklets]: "*" } });
  if (reason === "pod") {
    configure(["feature"]);
    writeFileSync(path.join(root, "node_modules/feature/Feature.podspec"), 's.dependency "RNWorklets/Core"');
  }
  if (reason === "worker") {
    const run = commands.run.getMockImplementation()!;
    commands.run.mockImplementationOnce(async (...args) => {
      await run(...args);
      commands.sources = ["node_modules/react-native-worklets/src/index.ts"];
    });
  }
  await analyze(root, reason === "preview" ? "preview" : "release");
  expect(report().included).toContain(worklets);
  expect(report().worklets.omitted).toBe(false);
  expect(runtimePlan().excludeWorklets).toBe(false);
  expect(commands.run).toHaveBeenCalledTimes(reason === "worker" ? 3 : 2);
});

test("explicitly excluding Worklets rejects a real consumer", async () => {
  installWorklets();
  const file = path.join(root, "desktop.config.json");
  const config = readJson(file);
  config.expo.autolinking.exclude.push(worklets);
  writeJson(file, config);
  module("feature", { spark: { nativeModules: true }, peerDependencies: { [worklets]: "*" } });
  await expect(analyze(root)).rejects.toThrow("required by included feature (peerDependencies)");
});

test("Worklets resolving only through the workspace is also automatically excluded", async () => {
  module(worklets, { spark: { nativeModules: true } });
  const app = path.join(root, "app");
  writeJson(path.join(app, "package.json"), { main: "index.ts" });
  renameSync(path.join(root, "desktop.config.json"), path.join(app, "desktop.config.json"));
  const result = await analyze(app);
  expect(result.excluded.map(pkg => pkg.name)).toContain(worklets);
});

test("workers that introduce Expo imports restore Expo registration and pods", async () => {
  const file = path.join(root, "package.json");
  const pkg = readJson(file);
  pkg.dependencies["@react-native-runtimes/core"] = "1";
  pkg.dependencies["expo-font"] = "1";
  writeJson(file, pkg);
  module("@react-native-runtimes/core");
  module("expo-font", { spark: { nativeModules: true } });
  writeJson(path.join(root, "node_modules/expo-font/expo-module.config.json"), { platforms: ["apple"] });
  commands.sources = [
    "/node_modules/@react-native-runtimes/core/index.ts",
    "/node_modules/@legendapp/spark-cli/dist/runtime-entry.cjs",
  ];
  const run = commands.run.getMockImplementation()!;
  commands.run.mockImplementation(async (cwd, args, { env }) => {
    if (env.SPARK_APP_ENTRY_GRAPH) {
      const expo = env.SPARK_RUNTIME_DISCOVERY ? [] : [{ package: "expo-font", chain: ["worker.ts", "expo-font"] }];
      writeJson(env.SPARK_APP_ENTRY_GRAPH, { captured: true, managed: true, expo });
    }
    return run(cwd, args, { env });
  });
  const result = await analyze(root);
  expect(commands.run).toHaveBeenCalledTimes(3);
  expect(runtimePlan().appEntry).toBe("expo");
  expect(report().appEntry.reason).toContain("worker.ts");
  expect(result.omitExpoModules).toBe(false);
  expect(report().included).toContain("expo-font");
});
