import { packages } from "../packages/config-plugin/desktop-packages.cjs";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, realpathSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createTwoFilesPatch, parsePatch } from "diff";
import { appPatchIssues, layerPatches, prepareNativePatches } from "../packages/config-plugin/native-patches.cjs";
import { libraryFixes, registryFindings } from "../packages/config-plugin/patch-registry.cjs";
import { validateAppPatches } from "../packages/cli/src/native-patch-preflight.ts";
import { installedPackages } from "../packages/cli/src/project.ts";

const repository = path.resolve(import.meta.dirname, "..");
const upstream = "one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\nnine\nten\neleven\ntwelve\n";
const fixed = upstream.replace("one", "ONE"), ported = upstream.replace("twelve", "TWELVE");
const diff = (before: string, after: string, file = "Native.mm") => createTwoFilesPatch(`a/${file}`, `b/${file}`, before, after);
let root: string, warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => { warn = vi.spyOn(console, "warn").mockImplementation(() => {}); });
afterEach(() => { rmSync(root, { recursive: true, force: true }); vi.restoreAllMocks(); });

const write = (file: string, content: string | object) => {
  const target = path.join(root, file);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, typeof content === "string" ? content : JSON.stringify(content, null, 2) + "\n");
};
const install = (directory: string, name: string, version = "1.0.0", extra = {}) => {
  rmSync(path.join(root, directory), { recursive: true, force: true });
  write(`${directory}/package.json`, { name, version, ...extra });
  write(`${directory}/Native.mm`, upstream);
};
function effective(directory: string) {
  const source = realpathSync(path.join(root, directory));
  return packages(root).get(source) ?? source;
}
const native = (directory: string) => readFileSync(path.join(effective(directory), "Native.mm"), "utf8");
const receipt = (directory: string) => JSON.parse(readFileSync(path.join(effective(directory), "package.json"), "utf8")).spark?.dependencyPatch;
const app = (extra = {}) => write("package.json", { name: "app", dependencies: { "@legendapp/spark": "1.0.0", host: "1.0.0", ported: "1.0.0" }, ...extra });

// host brings @scope/lib along. ported has a registry patch as well.
function fixture() {
  root = mkdtempSync(path.join(os.tmpdir(), "spark-library-fixes-"));
  const spark = "node_modules/@legendapp/spark";
  write(`${spark}/package.json`, { name: "@legendapp/spark", version: "1.0.0", spark: { bundledModuleRoot: "vendor" } });
  mkdirSync(path.join(root, spark, "vendor"));
  write(`${spark}/patches/registry.json`, { schema: 1, libraries: {
    ported: { kind: "patch", versions: [{ version: "1.0.0", minSpark: "0.0.1", patch: "ported.patch", integrity: "sha512-fixture", sha256: createHash("sha256").update(diff(upstream, ported)).digest("hex"), optional: true }] },
  } });
  write(`${spark}/patches/ported.patch`, diff(upstream, ported));
  write(`${spark}/patches/fixes/ported@1.0.0.patch`, diff(upstream, fixed));
  write(`${spark}/patches/fixes/@scope+lib@1.0.0.patch`, diff(upstream, fixed));
  install("node_modules/host", "host", "1.0.0", { dependencies: { "@scope/lib": "1.0.0" } });
  install(lib, "@scope/lib");
  install("node_modules/ported", "ported");
  app();
}
const lib = "node_modules/@scope/lib";

test("fixes reach libraries that others bring along, and join a registry patch for the same version", () => {
  fixture();
  prepareNativePatches(root);
  expect(native(lib)).toBe(fixed);
  expect(receipt(lib)).toMatchObject({ version: "1.0.0", patchHash: expect.stringMatching(/^[a-f0-9]{64}$/) });
  expect(native("node_modules/ported")).toBe(fixed.replace("twelve", "TWELVE"));
  const before = readFileSync(path.join(root, lib, "package.json"), "utf8");
  prepareNativePatches(root);
  expect(native(lib)).toBe(fixed);
  expect(readFileSync(path.join(root, lib, "package.json"), "utf8")).toBe(before);
  expect(validateAppPatches(root, installedPackages(root))).toEqual([]);
  expect(warn).not.toHaveBeenCalled();
});

test("other versions of a library stay as they are, without an error", () => {
  fixture();
  install(lib, "@scope/lib", "2.0.0");
  prepareNativePatches(root);
  expect(native(lib)).toBe(upstream);
  expect(receipt(lib)).toBeUndefined();
  expect(registryFindings(root)).toEqual([]);
});

test("spark.patches turns fixes off and takes them out again", () => {
  fixture();
  prepareNativePatches(root);
  app({ spark: { patches: { "@scope/lib": false } } });
  prepareNativePatches(root);
  expect(native(lib)).toBe(upstream);
  expect(receipt(lib)).toBeUndefined();
});

test("an app's patch goes on top of the fixes, and conflicting changes stop preparation", () => {
  fixture();
  prepareNativePatches(root);
  write("patches/@scope+lib@1.0.0.patch", diff(fixed, fixed.replace("twelve", "app")));
  prepareNativePatches(root);
  expect(native(lib)).toBe(fixed.replace("twelve", "app"));
  expect(appPatchIssues(root)).toEqual([]);
  // The app carries the same fix and more, from before Spark had it.
  for (const [name, directory] of [["@scope+lib", lib], ["ported", "node_modules/ported"]]) {
    const base = name === "ported" ? ported : upstream, own = base.replace("one", "ONE").replace("two", "app");
    write(`patches/${name}@1.0.0.patch`, diff(base, own));
    const before = native(directory);
    expect(appPatchIssues(root).length).toBeGreaterThan(0);
    expect(() => prepareNativePatches(root)).toThrow(name);
    expect(native(directory)).toBe(before);
    rmSync(path.join(root, `patches/${name}@1.0.0.patch`));
  }
  rmSync(path.join(root, "patches"), { recursive: true });
  app({ dependencies: { "@legendapp/spark": "1.0.0", host: "1.0.0", ported: "1.0.0", "@scope/lib": "1.0.0" } });
  prepareNativePatches(root);
  expect(native(lib)).toBe(fixed);
});

test("a conflicting package manager patch needs an explicit opt-out", () => {
  fixture();
  const own = fixed.replace("two", "app");
  write("patches/lib.patch", diff(upstream, own));
  app({ patchedDependencies: { "@scope/lib@1.0.0": "patches/lib.patch" } });
  write(`${lib}/Native.mm`, own);
  expect(() => prepareNativePatches(root)).toThrow("@scope/lib");
  expect(native(lib)).toBe(own);
  app({ patchedDependencies: { "@scope/lib@1.0.0": "patches/lib.patch" }, spark: { patches: { "@scope/lib": false } } });
  prepareNativePatches(root);
  expect(native(lib)).toBe(own);
  expect(receipt(lib)).toBeUndefined();
  expect(appPatchIssues(root)).toEqual([]);
});

test("unexpected drift in an installed package stops preparation", () => {
  fixture();
  write(`${lib}/Native.mm`, "unrecognized source");
  expect(() => prepareNativePatches(root)).toThrow("Native.mm");
  expect(native(lib)).toBe("unrecognized source");
  expect(receipt(lib)).toBeUndefined();
});

test("desktop fixes leave shared mobile dependencies alone", () => {
  fixture();
  const dependencies = {
    "react-native-screens": "4.23.0",
    "react-devtools-core": "6.1.5",
    "react-native-webgpu": "0.20.0",
    "@shopify/react-native-skia": "2.14.0",
  };
  cpSync(path.join(repository, "patches/fixes"), path.join(root, "node_modules/@legendapp/spark/patches/fixes"), { recursive: true });
  install("node_modules/host", "host", "1.0.0", { dependencies });
  for (const [name, version] of Object.entries(dependencies)) install(`node_modules/${name}`, name, version);
  prepareNativePatches(root);
  for (const name of Object.keys(dependencies)) expect(receipt(`node_modules/${name}`)).toBeUndefined();
});

test("every bundled fix is named after its library and fits the installed copy", () => {
  root = mkdtempSync(path.join(os.tmpdir(), "spark-library-fixes-"));
  const fixes = libraryFixes(path.join(repository, "packages/desktop/package.json"));
  const listed = Object.entries(fixes).flatMap(([name, versions]) => Object.entries(versions).map(([version, text]) => ({ name, version, text })));
  expect(listed).toHaveLength(readdirSync(path.join(repository, "patches/fixes")).length);
  for (const { name, version, text } of listed) {
    expect(parsePatch(text).length, name).toBeGreaterThan(0);
    const directory = path.join(repository, "node_modules", name);
    if (!existsSync(directory) || JSON.parse(readFileSync(path.join(directory, "package.json"), "utf8")).version !== version) continue;
    for (const { newFileName, oldFileName } of parsePatch(text)) {
      const file = newFileName!.replace(/^b\//, ""), target = path.join(root, name, file);
      mkdirSync(path.dirname(target), { recursive: true });
      if (oldFileName !== "/dev/null" || existsSync(path.join(directory, file))) cpSync(path.join(directory, file), target);
    }
    layerPatches(path.join(root, name), name, [{ text, apply: true, error: relative => `${name}: ${relative}` }]);
  }
});

test("nested and hoisted installs keep separate fixes and the host resolves its own copy", () => {
  fixture();
  const nested = "node_modules/host/node_modules/@scope/lib";
  install("node_modules/host", "host", "1.0.0", { dependencies: { "@scope/lib": "2.0.0" } });
  install(nested, "@scope/lib", "2.0.0");
  write("node_modules/@legendapp/spark/patches/fixes/@scope+lib@2.0.0.patch", diff(upstream, ported));
  write("node_modules/@legendapp/spark/patches/fixes/host@1.0.0.patch", diff(upstream, fixed));
  app({ dependencies: { host: "1.0.0", "@scope/lib": "1.0.0", "@legendapp/spark": "1.0.0" } });
  for (let pass = 0; pass < 2; pass++) {
    prepareNativePatches(root);
    expect(native(lib)).toBe(fixed);
    expect(native(nested)).toBe(ported);
    expect(realpathSync(path.join(effective("node_modules/host"), lib))).toBe(effective(nested));
    for (const original of [lib, nested]) expect(readFileSync(path.join(root, original, "Native.mm"), "utf8")).toBe(upstream);
  }
  const previous = effective(nested);
  rmSync(path.join(root, nested), { recursive: true });
  prepareNativePatches(root);
  expect(existsSync(previous)).toBe(false);
  expect(native(lib)).toBe(fixed);
  install(nested, "@scope/lib");
  prepareNativePatches(root);
  expect(effective(nested)).not.toBe(effective(lib));
  expect(native(nested)).toBe(fixed);
  expect(realpathSync(path.join(effective("node_modules/host"), lib))).toBe(effective(nested));
});
