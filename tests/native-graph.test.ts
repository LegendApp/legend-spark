import { expect, onTestFinished, test, vi } from "vitest";
import { mkdtempSync, mkdirSync, rmSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  VERSION,
  goConfigurationIssues,
  hashFiles,
  digest,
  dependencyStamp,
  nativePackages,
  lacksMacOSPod,
  nativePreparationFingerprint,
  nativePreparationInputs,
  installedPackages,
  localSigningIdentity,
  projectEnvironment,
  incompatible,
  runtimeFor,
  selection,
  type NativePackage,
  type Runtime,
} from "../packages/cli/src/project.ts";

test("CocoaPods preparation changes when identical native packages move", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "spark-native-preparation-"));
  try {
    writeFileSync(path.join(root, "package.json"), "{}");
    writeFileSync(path.join(root, "app.json"), JSON.stringify({ expo: { name: "Fixture" } }));
    const packages = ["before", "after"].map(directory => {
      const location = path.join(root, directory);
      mkdirSync(location);
      writeFileSync(path.join(location, "package.json"), JSON.stringify({ name: "fixture", version: "1.0.0" }));
      return { name: "fixture", root: location, json: {}, sdk: false, requires: [], signature: "same" } as NativePackage;
    });
    const original = nativePreparationFingerprint(root, [packages[0]]);
    expect(nativePreparationFingerprint(root, [packages[0]])).toBe(original);
    expect(nativePreparationFingerprint(root, [packages[1]])).not.toBe(original);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("CocoaPods preparation changes when a native source is added, not when one is edited", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "spark-native-sources-"));
  try {
    writeFileSync(path.join(root, "package.json"), "{}");
    writeFileSync(path.join(root, "app.json"), JSON.stringify({ expo: { name: "Fixture" } }));
    const location = path.join(root, "fixture");
    mkdirSync(path.join(location, "macos"), { recursive: true });
    writeFileSync(path.join(location, "package.json"), JSON.stringify({ name: "fixture", version: "1.0.0" }));
    writeFileSync(path.join(location, "macos/Module.mm"), "// one");
    const packages = [{ name: "fixture", root: location, json: {}, sdk: false, requires: [], signature: "same" } as NativePackage];
    const original = nativePreparationFingerprint(root, packages);
    writeFileSync(path.join(location, "macos/Module.mm"), "// edited");
    expect(nativePreparationFingerprint(root, packages)).toBe(original);
    writeFileSync(path.join(location, "macos/Added.mm"), "");
    expect(nativePreparationFingerprint(root, packages)).not.toBe(original);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("local development signing is opt-in and cannot affect distribution builds", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "spark-dev-signing-"));
  try {
    expect(localSigningIdentity(root, "dev")).toBe("-");
    mkdirSync(path.join(root, ".spark"));
    const settings = path.join(root, ".spark/settings.json");
    writeFileSync(settings, JSON.stringify({ macOSDevelopmentIdentity: "Apple Development: Example" }));
    expect(localSigningIdentity(root, "dev")).toBe("Apple Development: Example");
    for (const mode of ["release", "preview", "go"]) expect(localSigningIdentity(root, mode)).toBe("-");
    writeFileSync(settings, JSON.stringify({ macOSDevelopmentIdentity: "--invalid" }));
    expect(() => localSigningIdentity(root, "dev")).toThrow("signing certificate");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

function pkg(name: string, sdk = true, requires: string[] = []): NativePackage {
  return {
    name,
    root: `/packages/${name}`,
    json: { name, version: "1.0.0" },
    sdk,
    requires,
    signature: name + "-hash",
  };
}
test("production keeps reachable SDK features and transitive native requirements", () => {
  const graph = [
    pkg("dialogs"),
    pkg("menus"),
    pkg("host"),
    pkg("documents", true, ["dialogs", "host"]),
  ];
  const result = selection(graph, new Set(["documents"]));
  expect(result.included.map((p) => p.name)).toEqual([
    "dialogs",
    "host",
    "documents",
  ]);
  expect(result.excluded.map((p) => p.name)).toEqual(["menus"]);
});
test("retained third-party native packages keep their SDK dependencies", () => {
  const dependency = pkg("custom", false);
  dependency.json.dependencies = { dialogs: "1.0.0" };
  const result = selection(
    [pkg("dialogs"), pkg("menus"), dependency],
    new Set(),
  );
  expect(result.included.map((p) => p.name)).toEqual(["dialogs", "custom"]);
});
test("explicit native-only inclusions survive pruning and missing metadata fails", () => {
  expect(selection([pkg("menus")], new Set(), ["menus"]).excluded).toHaveLength(
    0,
  );
  expect(() => selection([pkg("menus")], new Set(), ["missing"])).toThrow(
    "not installed",
  );
  expect(() =>
    selection([pkg("menus", true, ["missing"])], new Set(["menus"])),
  ).toThrow("requires missing");
});
test("a runtime superset is compatible but missing or modified native code is not", () => {
  vi.stubEnv("SPARK_MACOS_ARCH", "arm64"); onTestFinished(() => { vi.unstubAllEnvs(); });
  const runtime: Runtime = {
    schema: 1,
    framework: VERSION,
    platform: "macos",
    arch: "arm64",
    mode: "go",
    fingerprint: "go",
    modules: { dialogs: "dialogs-hash", menus: "menus-hash" },
  };
  expect(incompatible(runtime, [pkg("dialogs")])).toEqual([]);
  expect(incompatible(runtime, [pkg("greeting", false)])).toEqual(["greeting"]);
  expect(
    incompatible(runtime, [{ ...pkg("dialogs"), signature: "changed" }]),
  ).toEqual(["dialogs"]);
});
test("native source content changes invalidate hashes without build-directory noise", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "spark-hash-"));
  try {
    mkdirSync(path.join(root, "ios/build"), { recursive: true });
    writeFileSync(path.join(root, "ios/Module.mm"), "one");
    const initial = hashFiles(root, ["ios"]);
    writeFileSync(path.join(root, "ios/build/cache"), "noise");
    expect(hashFiles(root, ["ios"])).toBe(initial);
    writeFileSync(path.join(root, "ios/Module.mm"), "two");
    expect(hashFiles(root, ["ios"])).not.toBe(initial);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test.each([{}, { sdk: true, requires: ["other"], upstreamIntegrity: "sha512-upstream" }])(
  "workspace and packed patch metadata produce the same native signature (%j)", (spark) => {
    const root = mkdtempSync(path.join(os.tmpdir(), "spark-patch-hash-"));
    try {
      const name = "patched-native";
      const module = path.join(root, "node_modules", name);
      mkdirSync(path.join(module, "ios"), { recursive: true });
      writeFileSync(path.join(root, "package.json"), JSON.stringify({ dependencies: { [name]: "1.0.0" } }));
      const manifest = { name, version: "1.0.0", codegenConfig: { name: "PatchedSpec" } };
      const file = path.join(module, "package.json");
      const source = path.join(module, "ios/Module.mm");
      writeFileSync(source, "native source");
      writeFileSync(file, JSON.stringify({ ...manifest, scripts: { prepare: "build", test: "test" }, spark: {
        ...spark, workspacePatch: { patchHash: "workspace" }, dependencyPatch: { patchHash: "dependency" },
      } }, null, 2));
      const workspace = nativePackages(root)[0]!.signature;
      writeFileSync(file, JSON.stringify({ ...manifest, scripts: { test: "test" }, spark: { ...spark, patchHash: "packed" } }));
      expect(nativePackages(root)[0]!.signature).toBe(workspace);
      writeFileSync(file, JSON.stringify({ ...manifest, ...(Object.keys(spark).length ? { spark } : {}) }));
      expect(nativePackages(root)[0]!.signature).toBe(workspace);
      writeFileSync(source, "changed native source");
      expect(nativePackages(root)[0]!.signature).not.toBe(workspace);
      writeFileSync(source, "native source");
      writeFileSync(file, JSON.stringify({ ...manifest, version: "2.0.0", spark }));
      expect(nativePackages(root)[0]!.signature).not.toBe(workspace);
      writeFileSync(file, JSON.stringify({ ...manifest, spark: { ...spark, nativeModules: true } }));
      expect(nativePackages(root)[0]!.signature).not.toBe(workspace);
    } finally { rmSync(root, { recursive: true, force: true }); }
  },
);
test("app and workspace patch bytes invalidate native reuse for the patched package only", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "spark-app-patch-hash-"));
  try {
    const native = "@scope/patched-native", series = "@scope/series-native", js = "js-only";
    const write = (file: string, text: string) => { mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); writeFileSync(path.join(root, file), text); };
    write("patches/@scope+patched-native@1.0.0.patch", "native patch");
    write("patches/js-only@1.0.0.patch", "js patch");
    // patch-package series files, found by filename only.
    write("patches/@scope+series-native+1.0.0+001+first.patch", "first");
    write("patches/@scope+series-native+1.0.0+002+second.patch", "second");
    const patchedDependencies = { [`${native}@1.0.0`]: "patches/@scope+patched-native@1.0.0.patch", [`${js}@1.0.0`]: "patches/js-only@1.0.0.patch" };
    const dependencies = { [native]: "1.0.0", [series]: "1.0.0", [js]: "1.0.0", "unpatched-native": "1.0.0", constructor: "1.0.0" };
    write("package.json", JSON.stringify({ workspaces: ["apps/*", "shell/.generated/host"], dependencies, patchedDependencies }));
    for (const name of [native, series, "unpatched-native", "constructor"]) {
      write(`node_modules/${name}/package.json`, JSON.stringify({ name, version: "1.0.0" }));
      write(`node_modules/${name}/Native.podspec`, "pod");
    }
    // Like React/ in react-native-macos: patched sources outside the hashed directories.
    write(`node_modules/${native}/React/View.mm`, "postimage");
    write(`node_modules/${js}/package.json`, JSON.stringify({ name: js, version: "1.0.0" }));
    // A workspace app relies on the root declaration; a generated workspace member lists the same files again.
    write("apps/app/package.json", JSON.stringify({ dependencies }));
    write("shell/.generated/host/package.json", JSON.stringify({ dependencies, patchedDependencies: Object.fromEntries(Object.entries(patchedDependencies).map(([key, file]) => [key, `../../../${file}`])) }));
    const roots = [".", "apps/app", "shell/.generated/host"].map(dir => path.join(root, dir));
    for (const dir of roots) write(path.join(path.relative(root, dir), "app.json"), JSON.stringify({ expo: { name: "Fixture" } }));
    const keys = () => roots.map(dir => {
      const packages = nativePackages(dir);
      return { signatures: Object.fromEntries(packages.map(pkg => [pkg.name, pkg.signature])), runtime: runtimeFor(dir, packages, "dev").fingerprint };
    });
    const initial = keys();
    expect(keys()).toEqual(initial);
    for (const key of initial) expect(key.signatures).toEqual(initial[0]!.signatures);
    for (const name of ["unpatched-native", "constructor"])
      expect(initial[0]!.signatures[name]).toBe(hashFiles(path.join(root, "node_modules", name), ["package.json", "Native.podspec"], false, [], true));
    write("patches/@scope+patched-native@1.0.0.patch", "edited native patch");
    write(`node_modules/${native}/React/View.mm`, "edited postimage");
    write("patches/@scope+series-native+1.0.0+002+second.patch", "edited second");
    const edited = keys();
    edited.forEach((key, index) => {
      expect(key.signatures).toEqual(edited[0]!.signatures);
      expect(key.signatures[native]).not.toBe(initial[index]!.signatures[native]);
      expect(key.signatures[series]).not.toBe(initial[index]!.signatures[series]);
      expect(key.signatures["unpatched-native"]).toBe(initial[index]!.signatures["unpatched-native"]);
      expect(key.runtime).not.toBe(initial[index]!.runtime);
    });
    write("patches/js-only@1.0.0.patch", "edited js patch");
    expect(keys()).toEqual(edited);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test("patch discovery reads pnpm YAML and only an owning workspace root", () => {
  const base = mkdtempSync(path.join(os.tmpdir(), "spark-patch-workspace-"));
  try {
    const write = (file: string, text: string) => { mkdirSync(path.dirname(path.join(base, file)), { recursive: true }); writeFileSync(path.join(base, file), text); };
    const app = (dir: string, json: object = {}) => {
      write(`${dir}/package.json`, JSON.stringify({ dependencies: { "native-lib": "1.0.0" }, ...json }));
      write(`${dir}/app.json`, JSON.stringify({ expo: { name: "Fixture" } }));
      write(`${dir}/node_modules/native-lib/package.json`, JSON.stringify({ name: "native-lib", version: "1.0.0" }));
      write(`${dir}/node_modules/native-lib/Native.podspec`, "pod");
      return path.join(base, dir);
    };
    const signature = (dir: string) => nativePackages(dir).find(pkg => pkg.name === "native-lib")!.signature;
    // A pnpm workspace declares a custom patch path only in YAML.
    write("pnpm/package.json", "{}");
    write("pnpm/pnpm-workspace.yaml", "packages:\n  - apps/*\npatchedDependencies:\n  native-lib@1.0.0: fixes/native.patch\n");
    write("pnpm/fixes/native.patch", "native patch");
    const member = app("pnpm/apps/member");
    const pnpmRoot = app("pnpm");
    const before = [signature(member), signature(pnpmRoot)];
    write("pnpm/fixes/native.patch", "edited native patch");
    expect(signature(member)).not.toBe(before[0]);
    expect(signature(pnpmRoot)).not.toBe(before[1]);
    // Neither a malformed unrelated ancestor, a workspace that does not list the app, nor a workspace outside a nested root applies.
    write("outer/package.json", JSON.stringify({ workspaces: ["inner", "listed"], patchedDependencies: { "native-lib@1.0.0": "patches/native.patch" } }));
    write("outer/patches/native.patch", "outer patch");
    write("outer/scratch/package.json", "{ malformed");
    const standalone = app("outer/scratch/standalone"), unlisted = app("outer/unlisted"), inner = app("outer/inner", { workspaces: [] }), listed = app("outer/listed");
    const [unpatched, patched] = [[standalone, unlisted, inner].map(signature), signature(listed)];
    expect(unpatched).toEqual(unpatched.map(() => unpatched[0]));
    expect(patched).not.toBe(unpatched[0]);
    write("outer/patches/native.patch", "edited outer patch");
    expect([standalone, unlisted, inner].map(signature)).toEqual(unpatched);
    expect(signature(listed)).not.toBe(patched);
    // pnpm's YAML wins over package.json and may list directory globs with a trailing separator; Bun reads only package.json.
    write("overlap/pnpm-workspace.yaml", "packages:\n  - apps/*/\npatchedDependencies:\n  native-lib@1.0.0: fixes/native.patch\n");
    write("overlap/package.json", JSON.stringify({ workspaces: ["apps/*"], patchedDependencies: { "native-lib@1.0.0": "bun/native.patch" } }));
    write("overlap/fixes/native.patch", "pnpm patch");
    write("overlap/bun/native.patch", "bun patch");
    const overlap = app("overlap/apps/member");
    let edits = 0;
    const active = (file: string) => { const previous = signature(overlap); write(`overlap/${file}`, `edit ${++edits}`); return signature(overlap) !== previous; };
    expect([active("fixes/native.patch"), active("bun/native.patch")]).toEqual([true, false]);
    write("overlap/bun.lock", "");
    expect([active("fixes/native.patch"), active("bun/native.patch")]).toEqual([false, true]);
    // A malformed pnpm-workspace.yaml at the app root leaves package.json patches in effect.
    const stray = app("stray", { patchedDependencies: { "native-lib@1.0.0": "patches/native.patch" } });
    write("stray/pnpm-workspace.yaml", "packages: [a\n");
    write("stray/patches/native.patch", "stray patch");
    const strayBefore = signature(stray);
    write("stray/patches/native.patch", "edited stray patch");
    expect(signature(stray)).not.toBe(strayBefore);
  } finally { rmSync(base, { recursive: true, force: true }); }
});
test("the preparation key follows sources a patch adds, removes or renames, not its hunks", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "spark-patch-sources-"));
  try {
    const write = (file: string, text: string) => { mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); writeFileSync(path.join(root, file), text); };
    write("app.json", JSON.stringify({ expo: { name: "Fixture" } }));
    write("package.json", JSON.stringify({ dependencies: { "native-lib": "1.0.0" } }));
    write("node_modules/native-lib/package.json", JSON.stringify({ name: "native-lib", version: "1.0.0" }));
    write("node_modules/native-lib/Native.podspec", "s.source_files = 'React/*.mm'");
    const moduleRoot = path.join(root, "node_modules/native-lib");
    expect(nativePreparationInputs(root, nativePackages(root)).packages[0]![2]).toBe(digest(hashFiles(moduleRoot, ["package.json", "src", "Native.podspec"]) + "[]"));
    write("package.json", JSON.stringify({ dependencies: { "native-lib": "1.0.0" }, patchedDependencies: { "native-lib@1.0.0": "patches/native.patch" } }));
    const key = (patch: string) => { write("patches/native.patch", patch); return nativePreparationFingerprint(root, nativePackages(root)); };
    const edit = (line: string) => `diff --git a/React/View.mm b/React/View.mm\n--- a/React/View.mm\n+++ b/React/View.mm\n@@ -1,3 +1,3 @@\n /*\n--- /dev/null\n${line}\n */\n`;
    const add = (name: string) => `diff --git a/${name} b/${name}\nnew file mode 100644\n--- /dev/null\n+++ b/${name}\t\n@@ -0,0 +1 @@\n+added\n`;
    const body = key(edit("+ordinary"));
    // Hunk lines that look like file headers are body edits.
    expect(key(edit("+++ b/React/View.mm"))).toBe(body);
    // A patch edited after install may no longer parse.
    expect(key(edit("+ordinary") + "+stray\n")).not.toBe(body);
    const sources = [
      add("React/New One.mm"),
      add("React/New Two.mm"),
      "diff --git a/React/View.mm b/React/Renamed.mm\nsimilarity index 100%\nrename from React/View.mm\nrename to React/Renamed.mm\n",
      "diff --git a/React/View.mm b/React/View.mm\ndeleted file mode 100644\n--- a/React/View.mm\n+++ /dev/null\n@@ -1 +0,0 @@\n-old\n",
    ].map(key);
    expect(new Set([body, ...sources]).size).toBe(5);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test("dependency stamps retain package scripts and patch receipts", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "spark-dependency-stamp-"));
  try {
    const file = path.join(root, "package.json");
    writeFileSync(file, JSON.stringify({ scripts: { prepare: "one" } }));
    const initial = dependencyStamp(root);
    writeFileSync(file, JSON.stringify({ scripts: { prepare: "two" } }));
    const changed = dependencyStamp(root);
    expect(changed).not.toBe(initial);
    writeFileSync(file, JSON.stringify({ scripts: { prepare: "two" }, spark: { workspacePatch: "receipt" } }));
    expect(dependencyStamp(root)).not.toBe(changed);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test("enriched-markdown postinstall assets do not change Runner compatibility", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "spark-markdown-hash-"));
  try {
    const name = "react-native-enriched-markdown";
    const module = path.join(root, "node_modules", name);
    mkdirSync(path.join(module, "cpp/highlight"), { recursive: true });
    writeFileSync(path.join(root, "package.json"), JSON.stringify({ dependencies: { [name]: "1.1.1" } }));
    writeFileSync(path.join(module, "package.json"), JSON.stringify({ name, version: "1.1.1", codegenConfig: { name: "MarkdownSpec" } }));
    const manifest = path.join(module, "cpp/highlight/grammar-versions.json");
    writeFileSync(manifest, "pinned grammars");
    const initial = nativePackages(root);
    for (const directory of ["cpp/highlight/vendor/grammars", "cpp/highlight/vendor/tree-sitter", "ios/vendor"]) {
      mkdirSync(path.join(module, directory), { recursive: true });
      writeFileSync(path.join(module, directory, "asset"), "restored by postinstall");
    }
    expect(nativePackages(root)[0]!.signature).toBe(initial[0]!.signature);
    writeFileSync(manifest, "changed grammar pin");
    const changed = nativePackages(root)[0]!.signature;
    expect(changed).not.toBe(initial[0]!.signature);
    writeFileSync(path.join(module, "ios/Module.mm"), "changed shipped native source");
    expect(nativePackages(root)[0]!.signature).not.toBe(changed);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test("Go permits ordinary identity but rejects app-specific native configuration", () => {
  expect(
    goConfigurationIssues({
      expo: {
        macos: {
          bundleIdentifier: "example.app",
          infoPlist: { CFBundleName: "App" },
        },
        plugins: ["@legendapp/spark-desktop-config"],
      },
    }),
  ).toEqual([]);
  expect(
    goConfigurationIssues({
      expo: { macos: { infoPlist: { CFBundleDocumentTypes: [] } } },
    }),
  ).toHaveLength(1);
  expect(
    goConfigurationIssues({ expo: { plugins: ["third-party-native-plugin"] } }),
  ).toHaveLength(1);
});

test("host-only and CNG-only edits invalidate the Go compatibility signature", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "spark-host-hash-"));
  try {
    writeFileSync(path.join(root, "package.json"), JSON.stringify({ dependencies: { "@legendapp/spark-desktop-app": "1", "@legendapp/spark-desktop-host": "1", "@legendapp/spark-desktop-config": "1" } }));
    for (const name of ["desktop-app", "desktop-host", "desktop-config"]) {
      const dir = path.join(root, "node_modules/@legendapp", name === "desktop" ? "spark" : `spark-${name}`); mkdirSync(dir, { recursive: true });
      writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: name === "desktop" ? "@legendapp/spark" : `@legendapp/spark-${name}`, version: "1", ...(name === "desktop-app" ? { spark: { nativeModules: true } } : {}) }));
    }
    const initial = nativePackages(root)[0]!.signature;
    writeFileSync(path.join(root, "node_modules/@legendapp/spark-desktop-host/AppDelegate.mm"), "changed native host");
    const hostChanged = nativePackages(root)[0]!.signature; expect(hostChanged).not.toBe(initial);
    writeFileSync(path.join(root, "node_modules/@legendapp/spark-desktop-config/app.plugin.cjs"), "changed native config");
    expect(nativePackages(root)[0]!.signature).not.toBe(hostChanged);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("Go launch identity is explicit, validated, and optional for opening a standalone binary", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "spark-project-env-"));
  try {
    expect(projectEnvironment(root)).toEqual({});
    writeFileSync(path.join(root, "app.json"), JSON.stringify({ expo: { name: "Demo", version: "2.3.4", extra: { spark: { projectId: "stable-id" } } } }));
    expect(projectEnvironment(root)).toEqual({ SPARK_WINDOW_CONFIG: "{}", SPARK_PROJECT_ID: "stable-id", SPARK_PROJECT_NAME: "Demo", SPARK_PROJECT_VERSION: "2.3.4" });
    writeFileSync(path.join(root, "app.json"), JSON.stringify({ expo: { macos: { bundleIdentifier: "test.project" }, extra: { spark: { projectId: "stable-id" } } } }));
    expect(projectEnvironment(root).SPARK_PROJECT_BUNDLE_IDENTIFIER).toBe("test.project");
    writeFileSync(path.join(root, "app.json"), JSON.stringify({ expo: { extra: { spark: { projectId: {} } } } }));
    expect(() => projectEnvironment(root)).toThrow("stable project identifier");
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test("optional native peers do not force unused integrations into production", () => {
  const packages = [
    { name: "host", sdk: false, requires: [], json: { peerDependencies: { webview: "*" }, peerDependenciesMeta: { webview: { optional: true } } } },
    { name: "webview", sdk: true, requires: [], json: {} },
  ] as any;
  expect(selection(packages, new Set()).included.map(pkg => pkg.name)).toEqual(["host"]);
  expect(selection(packages, new Set(["webview"])).included.map(pkg => pkg.name)).toEqual(["host", "webview"]);
  packages[0].json.dependencies = { webview: "1.0.0" };
  expect(selection(packages, new Set()).included.map(pkg => pkg.name)).toEqual(["host", "webview"]);
});

test("an optional peer in a parent workspace is not a native requirement unless the app declares it", () => {
  const workspace = mkdtempSync(path.join(os.tmpdir(), "spark-optional-parent-"));
  const root = path.join(workspace, "apps/consumer");
  const adapter = path.join(root, "node_modules/adapter");
  const optional = path.join(workspace, "node_modules/mobile-backend");
  const manifest = { name: "consumer", dependencies: { adapter: "1.0.0" } as Record<string, string> };
  try {
    mkdirSync(adapter, { recursive: true }); mkdirSync(optional, { recursive: true });
    writeFileSync(path.join(root, "package.json"), JSON.stringify(manifest));
    writeFileSync(path.join(adapter, "package.json"), JSON.stringify({ name: "adapter", version: "1.0.0", peerDependencies: { "mobile-backend": "1.0.0" }, peerDependenciesMeta: { "mobile-backend": { optional: true } } }));
    writeFileSync(path.join(optional, "package.json"), JSON.stringify({ name: "mobile-backend", version: "1.0.0", codegenConfig: { name: "MobileBackend" } }));
    expect(nativePackages(root).map(pkg => pkg.name)).not.toContain("mobile-backend");
    manifest.dependencies["mobile-backend"] = "1.0.0";
    writeFileSync(path.join(root, "package.json"), JSON.stringify(manifest));
    expect(nativePackages(root).map(pkg => pkg.name)).toContain("mobile-backend");
  } finally { rmSync(workspace, { recursive: true, force: true }); }
});

test("single-platform native discovery respects explicit autolinking exclusions", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "spark-native-exclusion-"));
  try {
    const module = path.join(root, "node_modules/optional-native");
    mkdirSync(module, { recursive: true });
    writeFileSync(path.join(module, "package.json"), JSON.stringify({ name: "optional-native", version: "1.0.0", codegenConfig: { name: "OptionalSpec" } }));
    writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "probe", dependencies: { "optional-native": "1.0.0" } }));
    const config = { expo: { name: "Probe", platforms: ["macos"], autolinking: { exclude: ["optional-native"] } } };
    writeFileSync(path.join(root, "app.json"), JSON.stringify(config));
    expect(nativePackages(root)).toEqual([]);
    expect(nativePackages(root, { applyExcludes: false }).map(pkg => pkg.name)).toEqual(["optional-native"]);
    config.expo.autolinking.exclude = [];
    writeFileSync(path.join(root, "app.json"), JSON.stringify(config));
    expect(nativePackages(root).map(pkg => pkg.name)).toEqual(["optional-native"]);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("dependency discovery accepts packages exposing only subpath entries", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "spark-subpaths-"));
  try {
    const module = path.join(root, "node_modules/@example/list");
    mkdirSync(module, { recursive: true });
    writeFileSync(path.join(module, "package.json"), JSON.stringify({ name: "@example/list", version: "1.0.0", exports: { "./native": "./native.js" } }));
    writeFileSync(path.join(module, "native.js"), "module.exports = {};");
    writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "probe", dependencies: { "@example/list": "1.0.0" } }));
    expect(installedPackages(root).map(pkg => pkg.name)).toEqual(["@example/list"]);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("app overrides retain patched native packages reached through linked workspaces", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "spark-native-override-"));
  try {
    const app = path.join(root, "app");
    const library = path.join(root, "library");
    for (const dir of [app, library]) mkdirSync(path.join(dir, "node_modules/native-fixture"), { recursive: true });
    const appManifest = { dependencies: { "linked-library": "file:../library" }, overrides: { "native-fixture": "file:patched.tgz" } };
    writeFileSync(path.join(app, "package.json"), JSON.stringify(appManifest));
    writeFileSync(path.join(library, "package.json"), JSON.stringify({ name: "linked-library", version: "1", dependencies: { "native-fixture": "1" } }));
    symlinkSync(library, path.join(app, "node_modules/linked-library"));
    for (const dir of [app, library]) {
      writeFileSync(path.join(dir, "node_modules/native-fixture/package.json"), JSON.stringify({ name: "native-fixture", version: "1", spark: { nativeModules: true } }));
    }
    const patched = path.join(app, "node_modules/native-fixture");
    expect(installedPackages(app).find(pkg => pkg.name === "native-fixture")?.root).toBe(realpathSync(patched));
    writeFileSync(path.join(app, "package.json"), JSON.stringify({ dependencies: appManifest.dependencies }));
    expect(installedPackages(app).find(pkg => pkg.name === "native-fixture")?.root).toBe(realpathSync(path.join(library, "node_modules/native-fixture")));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test.each(["react-native-enriched-markdown", "react-native-enriched-html", "react-native-webview", "@op-engineering/op-sqlite"])("optional backend %s enters discovery only through an app dependency", name => {
  const root = mkdtempSync(path.join(os.tmpdir(), "spark-optional-graph-"));
  try {
    const sdk = path.join(root, "node_modules/@legendapp/spark");
    const backend = path.join(root, "node_modules", name);
    mkdirSync(sdk, { recursive: true });
    mkdirSync(backend, { recursive: true });
    writeFileSync(path.join(root, "package.json"), JSON.stringify({ dependencies: { "@legendapp/spark": "1.0.0" } }));
    writeFileSync(path.join(sdk, "package.json"), JSON.stringify({ name: "@legendapp/spark", version: "1.0.0",
      peerDependencies: { [name]: "1.0.0" }, peerDependenciesMeta: { [name]: { optional: true } } }));
    writeFileSync(path.join(backend, "package.json"), JSON.stringify({ name, version: "1.0.0" }));
    expect(installedPackages(root).map(pkg => pkg.name)).not.toContain(name);
    writeFileSync(path.join(root, "package.json"), JSON.stringify({ dependencies: { "@legendapp/spark": "1.0.0" }, optionalDependencies: { [name]: "1.0.0" } }));
    expect(installedPackages(root).map(pkg => pkg.name)).toContain(name);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("codegen libraries whose podspecs list platforms without macOS are left out of macOS codegen", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "spark-macos-pod-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const pkg = (name: string, podspec: string | null, codegen = true) => {
    const directory = path.join(root, name);
    mkdirSync(directory);
    if (podspec !== null) writeFileSync(path.join(directory, "Lib.podspec"), podspec);
    return { name, root: directory, json: codegen ? { codegenConfig: { name: "Spec" } } : {} };
  };
  expect(lacksMacOSPod(pkg("ios-only", 's.platforms = { :ios => "15.1", :tvos => "15.1" }'))).toBe(true);
  expect(lacksMacOSPod(pkg("with-macos", 's.platforms = { :ios => "15.1", :osx => "11.0" }'))).toBe(false);
  expect(lacksMacOSPod(pkg("with-macos-new-syntax", "s.platforms = { ios: '11.0', osx: '10.15' }"))).toBe(false);
  expect(lacksMacOSPod(pkg("singular-ios", "s.platform = :ios, '13.4'"))).toBe(true);
  expect(lacksMacOSPod(pkg("singular-macos", "s.platform = :osx, '14.0'"))).toBe(false);
  expect(lacksMacOSPod(pkg("macos-in-comment", "s.platforms = { ios: '15.0' }\n# macos: not built"))).toBe(true);
  expect(lacksMacOSPod(pkg("osx-deployment-target", "s.platforms = { :ios => '15.1' }\ns.osx.deployment_target = '14.0'"))).toBe(false);
  expect(lacksMacOSPod(pkg("computed-platforms", "s.platforms = min_supported_versions"))).toBe(false);
  expect(lacksMacOSPod(pkg("all-platforms", "s.source_files = 'ios/**/*'"))).toBe(false);
  expect(lacksMacOSPod(pkg("no-codegen", 's.platforms = { :ios => "15.1" }', false))).toBe(false);
  expect(lacksMacOSPod(pkg("no-podspec", null))).toBe(false);
  expect(lacksMacOSPod(pkg("react-native-macos", 's.platforms = { :ios => "15.1" }'))).toBe(false);
});
