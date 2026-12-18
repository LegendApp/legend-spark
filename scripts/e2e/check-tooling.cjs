// Run with Node in the Kitchen Sink workspace so the public CommonJS entries resolve as they do for consumers.
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { createRequire } = require("node:module");
const { tmpdir } = require("node:os");
const path = require("node:path");
const consumer = createRequire(path.join(process.cwd(), "package.json"));
const sdk = name => consumer(`@legendapp/spark/${name}`);
const root = mkdtempSync(path.join(tmpdir(), "spark-tooling-"));

try {
  const cli = consumer.resolve("@legendapp/spark/cli");
  assert.match(execFileSync(process.execPath, [cli, "--help"], { encoding: "utf8" }), /spark build/);
  const { expo } = sdk("config").readConfig(process.cwd(), "macos");
  assert.equal(expo.macos.bundleIdentifier, "so.legend.spark.examples.kitchensink");
  assert.equal(typeof sdk("config-plugin")(expo).mods.macos.appDelegate, "function");
  assert.ok(sdk("schema.json").required.includes("projectId"));

  const config = path.join(root, "desktop.config.json");
  writeFileSync(config, JSON.stringify({ version: "1.0.0", macos: {} }));
  const identity = { name: "Probe", slug: "probe", macos: { bundleIdentifier: "org.example.probe" }, windows: { projectGuid: "674d6420-7d24-4c96-b1dc-78edea147cba" } };
  writeFileSync(path.join(root, "app.json"), JSON.stringify({ expo: identity }));
  sdk("init-template").initializeTemplate(root, false);
  assert.equal(JSON.parse(readFileSync(config, "utf8")).projectId, identity.windows.projectGuid);
  const native = sdk("native").withSparkNative({ dependencies: { probe: { root } } }, root);
  assert.equal(native.dependencies.probe.root, root);
  writeFileSync(config, JSON.stringify({ extends: "expo", projectId: identity.windows.projectGuid, platforms: ["macos"] }));
  const desktop = sdk("expo-config").withSparkExpo(identity, root)({});
  assert.deepEqual(desktop.platforms, ["macos"]);
  assert.equal(desktop.macos.bundleIdentifier, identity.macos.bundleIdentifier);

  const metro = sdk("metro").withDesktop({ projectRoot: process.cwd() });
  assert.ok(metro.resolver.unstable_conditionsByPlatform.macos.includes("react-native"));
  const entry = metro.resolver.resolveRequest({}, "@legendapp/spark/runtime-entry", "macos");
  assert.equal(entry.type, "sourceFile");
  assert.ok(readFileSync(entry.filePath).length);
  const serve = sdk("metro-gate").gate(root, request => request.url);
  assert.equal(serve({ url: "/index.bundle?platform=ios" }), "/index.bundle?platform=ios");
  globalThis.__THREADED_RUNTIME_ENV__ = true;
  sdk("app-entry").registerApp(() => assert.fail("A worker must not load the React application"));
} finally {
  rmSync(root, { recursive: true, force: true });
}
