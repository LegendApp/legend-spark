import { afterEach, beforeEach, expect, test } from "vitest";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { layerPatches } from "../packages/config-plugin/native-patches.cjs";
import { macOSEditedFiles, prepareMacOSDependencies } from "../packages/config-plugin/macos-dependencies.cjs";
import { libraryFixes } from "../packages/config-plugin/patch-registry.cjs";
import { runtimeFor } from "../packages/cli/src/project.ts";

const repository = path.resolve(import.meta.dirname, ".."), macOS = "react-native-macos";
const edits = (name: string) => createRequire(import.meta.url)(`./fixtures/legacy-patches/${name}.cjs`);
const originals = Object.entries(macOSEditedFiles).flatMap(([name, names]) => names.map(file => `node_modules/${name}/${file}`));
const files = originals.map(file => `.spark/macos/${file}`);
let root: string;
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const write = (file: string, content: string) => {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), content);
};
const contents = () => files.map(read);
const fingerprint = () => runtimeFor(root, [], "dev").fingerprint;
// What a reinstall leaves behind.
function reinstall() {
  const text = edits("rtl-text-alignment");
  for (const [file, replacements] of [
    ["ScrollView/RCTScrollViewComponentView.mm", edits("rtl-scroll-view").replacements],
    ["TextInput/RCTTextInputComponentView.mm", edits("rtl-text-input-alignment").replacements],
    ["RCTAttributedTextUtils.mm", [[text.before, text.after]]],
  ] as [string, [string, string][]][]) {
    const target = files.find(name => name.endsWith(file))!, edited = read(target);
    const original = [...replacements].reverse().reduce((source, [before, after]) => source.replace(after, () => before), edited);
    expect(original, file).not.toBe(edited);
    write(target, original);
  }
}
beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "spark-macos-dependencies-"));
  write("package.json", JSON.stringify({ name: "app", dependencies: { [macOS]: "0.83.2", "expo-modules-autolinking": "55.0.28" } }));
  write("app.json", JSON.stringify({ expo: { name: "Fixture", slug: "fixture" } }));
  for (const [name, version] of [[macOS, "0.83.2"], ["expo-modules-autolinking", "55.0.28"]]) write(`node_modules/${name}/package.json`, JSON.stringify({ name, version }));
  for (const file of originals) { mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); cpSync(path.join(repository, file), path.join(root, file)); }
  prepareMacOSDependencies(root);
});
afterEach(() => { rmSync(root, { recursive: true, force: true }); });

test("a reinstalled React Native macOS gets Spark's edits back, and an app built without them isn't current", () => {
  const complete = contents(), current = fingerprint();
  reinstall();
  expect(fingerprint()).not.toBe(current);
  prepareMacOSDependencies(root);
  expect(contents()).toEqual(complete);
  expect(fingerprint()).toBe(current);
});

test("edits and the bundled fixes combine in either order", () => {
  const text = libraryFixes(path.join(repository, "packages/desktop/package.json"))[macOS]!["0.83.2"]!.split(/^(?=diff --git )/m)
    .filter(patch => macOSEditedFiles[macOS]!.some(file => patch.startsWith(`diff --git a/${file} `))).join("");
  const layer = (apply: boolean) => layerPatches(path.join(root, ".spark/macos/node_modules", macOS), macOS, [{ text, apply, error: relative => `Cannot apply ${relative}` }]);
  layer(false);
  prepareMacOSDependencies(root);
  const plain = contents();
  layer(true);
  const fixed = contents();
  expect(fixed).not.toEqual(plain);
  layer(true);
  prepareMacOSDependencies(root);
  expect(contents()).toEqual(fixed);
  layer(false);
  expect(contents()).toEqual(plain);
  reinstall();
  layer(true);
  prepareMacOSDependencies(root);
  expect(contents()).toEqual(fixed);
});

test("a file the edits don't know stops the build and stays as it is", () => {
  for (const file of files) {
    const complete = read(file);
    write(file, "// Another version\n");
    expect(() => prepareMacOSDependencies(root), file).toThrow("changed");
    expect(read(file)).toBe("// Another version\n");
    write(file, complete);
  }
});

test("every file a patch changes counts towards the build, wherever it is", () => {
  const patch = (file: string) => `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -1 +1 @@\n-old\n+new\n`;
  const own = "node_modules/library/deep/Own.mm", spark = "node_modules/library/deep/Spark.mm", other = "node_modules/library/deep/Other.mm";
  write("package.json", JSON.stringify({ name: "app", dependencies: { library: "1.0.0" } }));
  write("node_modules/library/package.json", JSON.stringify({ name: "library", version: "1.0.0" }));
  write("node_modules/library/.spark-base.patch", patch("deep/Spark.mm"));
  write("patches/library@1.0.0.patch", patch("deep/Own.mm"));
  for (const file of [own, spark, other]) write(file, "new\n");
  const current = fingerprint();
  for (const file of [own, spark]) {
    write(file, "old\n");
    expect(fingerprint(), file).not.toBe(current);
    write(file, "new\n");
  }
  write(other, "changed\n");
  expect(fingerprint()).toBe(current);
});

test("desktop preparation leaves Expo's iOS podspec discovery unchanged", async () => {
  const dir = path.join(root, ".spark/macos/node_modules/expo-modules-autolinking/build");
  const upstream = path.join(repository, "node_modules/expo-modules-autolinking/build");
  for (const file of ["memoize.js", "reactNativeConfig/iosResolver.js"]) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    cpSync(path.join(upstream, file), path.join(dir, file));
  }
  const { resolveDependencyConfigImplIosAsync } = createRequire(import.meta.url)(path.join(dir, "reactNativeConfig/iosResolver.js"));
  write("probe/real", "podspec");
  const folder = path.join(root, "probe");
  const spec = path.join(folder, "Example.podspec");
  symlinkSync("real", spec);
  const previous = process.env.SPARK_DESKTOP_AUTOLINK;
  try {
    process.env.SPARK_DESKTOP_AUTOLINK = "macos";
    expect((await resolveDependencyConfigImplIosAsync({ path: folder })).podspecPath).toBe(spec);
    delete process.env.SPARK_DESKTOP_AUTOLINK;
    expect(await resolveDependencyConfigImplIosAsync({ path: folder })).toBeNull();
    write("probe/Other.podspec", "ordinary");
    expect((await resolveDependencyConfigImplIosAsync({ path: folder })).podspecPath).toBe(path.join(folder, "Other.podspec"));
  } finally {
    if (previous === undefined) delete process.env.SPARK_DESKTOP_AUTOLINK;
    else process.env.SPARK_DESKTOP_AUTOLINK = previous;
  }
});
