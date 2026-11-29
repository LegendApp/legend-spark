import { expect, test } from "vitest";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { selection, nativePackages, validateBuildModules } from "../packages/cli/src/project.ts";
const root = path.resolve(import.meta.dirname, "..");
const require = createRequire(import.meta.url);
const rnRequire = createRequire(require.resolve("react-native/package.json"));
const { combineSchemasInFileList } = rnRequire("@react-native/codegen/lib/cli/combine/combine-js-to-schema.js");
for (const directory of ["packages", "fixtures"]) for (const name of readdirSync(path.join(root, directory))) {
  const packageRoot = path.join(root, directory, name);
  const pkg = JSON.parse(readFileSync(path.join(packageRoot, "package.json"), "utf8"));
  if (!pkg.codegenConfig) continue;
  test(`${pkg.name}: native specs generate Apple bindings for every declared provider`, () => {
    const schema = combineSchemasInFileList([path.join(packageRoot, pkg.codegenConfig.jsSrcsDir)], "ios", undefined, pkg.codegenConfig.name);
    for (const name of Object.keys(pkg.codegenConfig.ios.modulesProvider ?? {})) {
      const module: any = Object.values(schema.modules).find((entry: any) => entry.moduleName === name);
      expect(module).toBeDefined();
      // Names ending in Windows silently exclude Apple bindings, including macOS.
      expect(module.excludedPlatforms ?? []).not.toContain("iOS");
    }
    for (const name of Object.keys(pkg.codegenConfig.ios.componentProvider ?? {})) {
      expect(Object.values(schema.modules).some((entry: any) => entry.type === "Component" && entry.components[name])).toBe(true);
    }
    expect(readdirSync(packageRoot).some(name => name.endsWith(".podspec"))).toBe(true);
  });
}
test("SparkTextInput direct events do not collide with React Native macOS bubbling events", () => {
  const { TypeScriptParser } = rnRequire("@react-native/codegen/lib/parsers/typescript/parser");
  const { generate } = rnRequire("@react-native/codegen/lib/generators/components/GenerateViewConfigJs");
  const schema = new TypeScriptParser().parseFile(path.join(root, "packages/ui/src/SparkTextInputNativeComponent.ts"));
  const generated: string = generate("SparkTextInput", schema).get("SparkTextInputNativeViewConfig.js");
  const directTable = generated.match(/directEventTypes: (\{[\s\S]+?\n  \})/)?.[1];
  expect(directTable).toBeDefined();
  const directEvents = Object.keys(new Function(`return (${directTable})`)());

  const rnMacOS = path.dirname(require.resolve("react-native-macos/package.json"));
  const readBubblingEvents = (platform: "ios" | "macos", iosEvents?: object) => {
    const source = readFileSync(path.join(rnMacOS, "Libraries/NativeComponent", `BaseViewConfig.${platform}.js`), "utf8");
    // The event tables are JavaScript literals inside otherwise Flow-typed modules.
    const table = source.match(/const bubblingEventTypes = (\{[\s\S]+?\n\});/)?.[1];
    expect(table).toBeDefined();
    return new Function("PlatformBaseViewConfigIos", `return (${table})`)({ bubblingEventTypes: iosEvents });
  };
  const bubblingEvents = readBubblingEvents("macos", readBubblingEvents("ios"));
  for (const event of directEvents) {
    expect(Object.hasOwn(bubblingEvents, event), `Event cannot be both direct and bubbling: ${event}`).toBe(false);
  }
});

test("SDK production selection retains host and only the imported capability pods", () => {
  const packages = nativePackages(root);
  const result = selection(packages, new Set(["@legendapp/spark-clipboard"]));
  expect(result.included.map(pkg => pkg.name)).toContain("@legendapp/spark-desktop-app");
  expect(result.included.map(pkg => pkg.name)).toContain("@legendapp/spark-clipboard");
  expect(result.excluded.map(pkg => pkg.name)).toContain("react-native-webview");
  expect(result.excluded.map(pkg => pkg.name)).toContain("@op-engineering/op-sqlite");
  for (const name of ["desktop-windows", "desktop-links", "desktop-shortcuts", "file-dialog", "native-menu", "context-menu", "secure-storage", "file-system", "notifications", "tray", "updates", "processes", "system", "global-shortcuts", "message-dialog", "drag-drop"])
    expect(result.excluded.map(pkg => pkg.name)).toContain(name === "desktop" ? "@legendapp/spark" : `@legendapp/spark-${name}`);
}, 60_000); // Hashes the sources of every native package: under a second locally, up to 5.8 s on a loaded CI runner.
test("test-only modules cannot leak into Go or distribution binaries", () => {
  const packages = [{ name: "@legendapp/spark-sdk-test-driver", json: { spark: { testOnly: true } } }] as any;
  expect(() => validateBuildModules("go", packages)).toThrow("test fixture");
  expect(() => validateBuildModules("release", packages)).toThrow("Test-only");
  expect(() => validateBuildModules("dev", packages)).not.toThrow();
});

test("filesystem consumers retain file helpers without linking native dialog UI", () => {
  const result = selection(nativePackages(root), new Set(["@legendapp/spark-file-system"]));
  expect(result.included.map(pkg => pkg.name)).not.toContain("@legendapp/spark-file-dialog");
}, 60_000); // Hashes the sources of every native package, as the selection test above does.
