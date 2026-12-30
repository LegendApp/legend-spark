import { expect, test, vi } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, linkSync, rmSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { installWorkspaceAdapters } from "../scripts/install-workspace-adapters.ts";
import { createPatch } from "diff";
import { transformSync } from "@babel/core";
function fixture() {
  const root = mkdtempSync(path.join(os.tmpdir(), "spark-workspace-adapter-"));
  const pkg = path.join(root, "node_modules/probe"); mkdirSync(pkg, { recursive: true });
  mkdirSync(path.join(root, "patches/workspace"), { recursive: true });
  writeFileSync(path.join(root, "patches/workspace/upstream.json"), JSON.stringify({ probe: { version: "1.0.0", integrity: "sha512-probe" } }));
  writeFileSync(path.join(root, "package.json"), JSON.stringify({ dependencies: { probe: "1.0.0" }, sparkWorkspacePatches: { "probe@1.0.0": "probe.patch" } }));
  writeFileSync(path.join(pkg, "package.json"), JSON.stringify({ name: "probe", version: "1.0.0" }));
  writeFileSync(path.join(root, "cache.js"), "old\n"); linkSync(path.join(root, "cache.js"), path.join(pkg, "index.js"));
  writeFileSync(path.join(root, "probe.patch"), "diff --git a/index.js b/index.js\n--- a/index.js\n+++ b/index.js\n@@ -1 +1 @@\n-old\n+new\ndiff --git a/windows/nested/module.cpp b/windows/nested/module.cpp\nnew file mode 100644\n--- /dev/null\n+++ b/windows/nested/module.cpp\n@@ -0,0 +1 @@\n+native\n");
  return { root, pkg, close: () => rmSync(root, { recursive: true, force: true }) };
}
test("workspace adapters add nested native files, preserve cache hardlinks, and survive reinstall", () => {
  const f = fixture();
  try {
    installWorkspaceAdapters(f.root); installWorkspaceAdapters(f.root);
    expect(readFileSync(path.join(f.pkg, "index.js"), "utf8")).toBe("new\n");
    expect(readFileSync(path.join(f.root, "cache.js"), "utf8")).toBe("old\n");
    expect(readFileSync(path.join(f.pkg, "windows/nested/module.cpp"), "utf8")).toBe("native\n");
    expect(JSON.parse(readFileSync(path.join(f.pkg, "package.json"), "utf8")).spark.workspacePatch).toMatchObject({ schema: 1, version: "1.0.0", upstreamIntegrity: "sha512-probe" });
  } finally { f.close(); }
});
test("workspace adapters reject an unexpected upstream version or changed source", () => {
  const f = fixture();
  try {
    writeFileSync(path.join(f.pkg, "index.js"), "unrecognized\n");
    expect(() => installWorkspaceAdapters(f.root)).toThrow("Cannot apply");
    writeFileSync(path.join(f.pkg, "package.json"), JSON.stringify({ name: "probe", version: "2.0.0" }));
    expect(() => installWorkspaceAdapters(f.root)).toThrow("needs probe@1.0.0");
  } finally { f.close(); }
});

test("manifest patches survive receipt stamping, interruption, and repeated installs", () => {
  const f = fixture();
  try {
    const original = { name: "probe", version: "1.0.0", files: ["index.js"] };
    const adapted = { ...original, files: ["index.js", "windows"], spark: { sdk: true } };
    const manifestFile = path.join(f.pkg, "package.json");
    const upstream = JSON.stringify(original, null, 2) + "\n";
    writeFileSync(manifestFile, upstream);
    linkSync(manifestFile, path.join(f.root, "cached-package.json"));
    const sourcePatch = readFileSync(path.join(f.root, "probe.patch"), "utf8");
    const manifestPatch = createPatch("package.json", upstream, JSON.stringify(adapted, null, 2) + "\n");
    writeFileSync(path.join(f.root, "probe.patch"), manifestPatch + sourcePatch);
    installWorkspaceAdapters(f.root);
    const firstInstall = readFileSync(manifestFile, "utf8");
    expect(JSON.parse(firstInstall).spark.workspacePatch.schema).toBe(1);
    installWorkspaceAdapters(f.root);
    expect(readFileSync(manifestFile, "utf8")).toBe(firstInstall);
    expect(readFileSync(path.join(f.root, "cached-package.json"), "utf8")).toBe(upstream);

    writeFileSync(path.join(f.pkg, "index.js"), "unrecognized\n");
    expect(() => installWorkspaceAdapters(f.root)).toThrow("Cannot apply");
    expect(readFileSync(manifestFile, "utf8")).toBe(firstInstall);

    // Reinstall can restore one upstream file while retaining the patched manifest.
    writeFileSync(path.join(f.pkg, "index.js"), "old\n");
    installWorkspaceAdapters(f.root);
    expect(readFileSync(path.join(f.pkg, "index.js"), "utf8")).toBe("new\n");
    expect(readFileSync(manifestFile, "utf8")).toBe(firstInstall);

    const changed = JSON.parse(firstInstall); changed.spark.sdk = false;
    writeFileSync(manifestFile, JSON.stringify(changed, null, 2) + "\n");
    expect(() => installWorkspaceAdapters(f.root)).toThrow("Cannot apply");
    expect(JSON.parse(readFileSync(manifestFile, "utf8")).spark.sdk).toBe(false);
  } finally { f.close(); }
});

test.each(["", 'if (process.platform !== "win32") { module.exports = {}; return; }\n'])("Windows platform discovery parses in Expo and skips its CLI off Windows (previous guard: %j)", previousGuard => {
  const f = fixture();
  try {
    const directory = path.join(f.root, "node_modules/react-native-windows");
    mkdirSync(directory);
    const file = path.join(directory, "react-native.config.js");
    const upstream = `const cli = require("@react-native-windows/cli");
module.exports = {
  platforms: { windows: { npmPackageName: "react-native-windows" } },
  healthChecks: cli.getHealthChecks(),
};
`;
    writeFileSync(file, previousGuard + upstream);
    linkSync(file, path.join(f.root, "cached-windows-config.js"));
    installWorkspaceAdapters(f.root);
    const adapted = readFileSync(file, "utf8");
    expect(adapted).not.toBe(upstream);
    installWorkspaceAdapters(f.root);
    expect(readFileSync(file, "utf8")).toBe(adapted);
    expect(readFileSync(path.join(f.root, "cached-windows-config.js"), "utf8")).toBe(previousGuard + upstream);
    // Expo's config loader parses CommonJS as a module before evaluating it.
    expect(() => transformSync(adapted, { configFile: false, babelrc: false, sourceType: "module" })).not.toThrow();
    const evaluate = new Function("module", "process", "require", adapted);
    for (const platform of ["darwin", "linux"]) {
      const module = { exports: {} };
      evaluate(module, { platform }, () => { throw new Error("Windows CLI loaded off Windows"); });
      expect(module.exports).toEqual({});
    }
    const module = { exports: {} as any };
    const cli = { commands: [], getHealthChecks: () => ["windows-tools"] };
    evaluate(module, { platform: "win32" }, (name: string) => {
      expect(name).toBe("@react-native-windows/cli");
      return cli;
    });
    expect(module.exports.platforms.windows.npmPackageName).toBe("react-native-windows");
    expect(module.exports.healthChecks).toEqual(["windows-tools"]);
  } finally { f.close(); }
});

test.each(["ios", "android", "web"])("framework adapter setup skips %s", platform => {
  const f = fixture();
  vi.stubEnv("SPARK_PLATFORM", platform);
  try {
    installWorkspaceAdapters(f.root);
    expect(readFileSync(path.join(f.pkg, "index.js"), "utf8")).toBe("old\n");
  } finally {
    vi.unstubAllEnvs();
    f.close();
  }
});
