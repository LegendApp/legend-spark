import { desktopCopy, packages as desktopPackages } from "@legendapp/spark-desktop-config/desktop-packages.cjs";
import { patchSourceSHA } from "@legendapp/spark-desktop-config/patch-registry.cjs";
import { SparkError, validatePackageSettings } from "@legendapp/spark-desktop-config/validation.cjs";
import { assertEnrichedHtmlPins } from "./enriched-html-pins.ts";
import { nativeWindowOptions } from "@legendapp/spark-window-options";
import { appPatchEntries, prepareNativePatches, removeExpoApplicationAlias, patchExpoComputerName } from "@legendapp/spark-desktop-config/native-patches.cjs";
import { macOSEditedFiles } from "@legendapp/spark-desktop-config/macos-dependencies.cjs";
import { macOSReleaseSettings, macOSSourcePathSettings } from "./macos-release.ts";
import { projectPlatform, architecture, type DesktopPlatform } from "./platform.ts";
import { resolveHelpers } from "./helpers.ts";
import { readConfig as readAppConfig, prepareConfig, writeUpdates, statePath, isUniversal, isExpoProject } from "@legendapp/spark-desktop-config/config.cjs";
export { readAppConfig, prepareConfig, writeUpdates, statePath, isUniversal };
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import {
  existsSync,
  readFileSync,
  readdirSync,
  realpathSync,
} from "node:fs";
import path from "node:path";

import { readJson, writeJson } from "./json.ts";
import { readPnpmConfig } from "./package-manager-config.ts";
import { parsePatch } from "diff";
export { readJson, writeJson };

export const VERSION = "0.0.12";
export type Package = { name: string; root: string; json: any };
export type NativePackage = Package & {
  signature: string;
  sdk: boolean;
  requires: string[];
};
export type Runtime = {
  patchSourceSHA?: string;
  sourceRevision?: string;
  schema: 1;
  framework: string;
  platform: DesktopPlatform;
  arch: "arm64" | "x64";
  mode: string;
  fingerprint: string;
  modules: Record<string, string>;
};
export function digest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}
export function stateFile(root: string, name: string) {
  return statePath(root, name);
}
export function entryFile(root: string) {
  if (isExpoProject(root)) {
    const appRequire = createRequire(path.join(root, "package.json"));
    const expoRequire = createRequire(appRequire.resolve("expo/package.json"));
    return path.relative(root, expoRequire("@expo/config/paths").resolveEntryPoint(root, { platform: projectPlatform(root) }));
  }
  return readJson(path.join(root, "package.json")).main ?? "index.ts";
}
export function installedPackages(root: string): Package[] {
  const found = new Map<string, Package>();
  const manifest = readJson(path.join(root, "package.json"));
  const appRequire = createRequire(path.join(root, "package.json"));
  const queue = [{ root, json: manifest, app: true }];
  const visited = new Set<string>();
  while (queue.length) {
    const current = queue.shift()!;
    validatePackageSettings(current.json.spark, current.root);
    const contextualRequire = createRequire(path.join(current.root, current.json.spark?.bundledModuleRoot ?? ".", "package.json"));
    const bundled = current.json.spark?.bundledModules ?? current.json.bundledDependencies ?? current.json.bundleDependencies;
    const names = Object.keys({
      ...Object.fromEntries((Array.isArray(bundled) ? bundled : []).map(name => [name, true])),
      ...current.json.dependencies,
      ...Object.fromEntries(Object.entries(current.json.optionalDependencies ?? {})
        .filter(([name]) => ["react-native-vision-camera", "react-native-nitro-image", "react-native-enriched-markdown", "react-native-enriched-html", "react-native-webview", "@op-engineering/op-sqlite"].includes(name))),
      ...(current.app ? current.json.devDependencies : {}),
      // Optional peers do not require a native module. If an application uses
      // one, its own dependency edge includes it. Resolving optional peers here
      // can accidentally pull native modules from a parent workspace.
      ...Object.fromEntries(Object.entries(current.json.peerDependencies ?? {})
        .filter(([name]) => !current.json.peerDependenciesMeta?.[name]?.optional)),
    }).sort();
    for (const name of names) {
      // Linked workspace packages resolve peers from their original checkout.
      // Explicit app overrides must select the app's installed native copy.
      const req = Object.hasOwn(manifest.overrides ?? {}, name) ? appRequire : contextualRequire;
      let file: string | undefined;
      try {
        file = req.resolve(`${name}/package.json`);
      } catch {
        // Packages with exports hiding package.json still have an owning directory.
        try {
          // Subpath-only packages (e.g. @legendapp/list/react-native) may
          // expose neither package.json nor a root entry. Inspect Node's
          // package search locations without requiring a public root export.
          const manifest = req.resolve.paths(name)?.map(base => path.join(base, name, "package.json"))
            .find(candidate => existsSync(candidate));
          if (manifest) file = manifest;
          else {
            let dir = path.dirname(req.resolve(name));
            while ((!existsSync(path.join(dir, "package.json")) || typeof readJson(path.join(dir, "package.json")).name !== "string") && dir !== path.dirname(dir))
              dir = path.dirname(dir);
            file = path.join(dir, "package.json");
          }
        } catch {}
      }
      if (!file || !existsSync(file)) {
        if (current.json.spark?.bundledModules?.includes(name)) throw new SparkError(`package.json spark.bundledModules includes missing package ${name}`);
        if (current.app &&
          (current.json.dependencies?.[name] || current.json.devDependencies?.[name]))
          throw new Error(`Dependency ${name} is not installed yet. Finish the package installation, then retry.`);
        continue;
      }
      const dir = realpathSync(path.dirname(file));
      if (visited.has(dir)) continue;
      visited.add(dir);
      const json = readJson(file);
      const prior = found.get(json.name);
      if (
        prior &&
        prior.json.version !== json.version &&
        (json.codegenConfig ||
          json.spark ||
          existsSync(path.join(dir, "expo-module.config.json")))
      ) {
        throw new Error(
          `Conflicting native versions for ${json.name}: ${prior.json.version} and ${json.version}`,
        );
      }
      found.set(json.name, { name: json.name, root: dir, json });
      queue.push({ root: dir, json, app: false });
    }
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}
export function hashFiles(root: string, entries: string[], windows = false, excluded: string[] = [], nativeSignature = false): string {
  const hash = createHash("sha256");
  function visit(relative: string) {
    if (excluded.includes(relative.split(path.sep).join("/"))) return;
    const file = path.join(root, relative);
    if (!existsSync(file)) return;
    try {
      const children = readdirSync(file, { withFileTypes: true });
      for (const child of children.sort((a, b) =>
        a.name.localeCompare(b.name),
      )) {
        if (
          ["node_modules", "build", ".git", "Pods"].includes(child.name) || child.isSymbolicLink() ||
          (windows && (["Generated Files", "codegen", "obj", "x64", "ARM64", "Debug", "Release", ".vs", "packages", "packages.lock.json"].includes(child.name) || child.name.endsWith(".vcxproj.user") || child.name.startsWith("AutolinkedNativeModules.g.")))
        )
          continue;
        visit(path.join(relative, child.name));
      }
    } catch (error: any) {
      if (error.code !== "ENOTDIR") throw error;
      let content: string | Buffer = readFileSync(file);
      if (nativeSignature && relative === "package.json") {
        // Installation receipts and lifecycle scripts differ between workspace and packed copies.
        const manifest = JSON.parse(content.toString());
        delete manifest.scripts;
        if (manifest.spark) {
          delete manifest.spark.workspacePatch;
          delete manifest.spark.dependencyPatch;
          delete manifest.spark.patchHash;
          if (!Object.keys(manifest.spark).length) delete manifest.spark;
        }
        content = JSON.stringify(manifest);
      }
      hash.update(relative.split(path.sep).join("/")).update(content);
    }
  }
  for (const entry of entries.sort()) visit(entry);
  return hash.digest("hex");
}
function patchManifest(dir: string) {
  const json = existsSync(path.join(dir, "package.json")) ? readJson(path.join(dir, "package.json")) : {};
  // pnpm's YAML overrides package.json; Bun reads only package.json.
  const manager = json.packageManager?.split("@")[0] ?? (["bun.lock", "bun.lockb"].some(lock => existsSync(path.join(dir, lock))) ? "bun" : "pnpm");
  let pnpm: any;
  // pnpm reports a malformed file itself; patch discovery must not fail first, as in an npm app with a stray file.
  if (manager === "pnpm" && existsSync(path.join(dir, "pnpm-workspace.yaml"))) try { pnpm = readPnpmConfig(dir).toJS() ?? {}; } catch {}
  const workspaces = pnpm ? pnpm.packages ?? [] : Array.isArray(json.workspaces) ? json.workspaces : json.workspaces && (json.workspaces.packages ?? []);
  return { dir, workspaces: workspaces as string[] | undefined, json: { ...json, patchedDependencies: { ...json.patchedDependencies, ...pnpm?.patchedDependencies } } };
}
// Package managers apply the app's and its workspace root's patches without changing a package's version,
// and the patched files may lie outside the hashed directories (react-native-macos's React/).
export function appPatchFiles(root: string) {
  const roots = [patchManifest(root)], inspected = [root];
  for (let dir = path.dirname(root); !roots[0]!.workspaces && dir !== path.dirname(dir); dir = path.dirname(dir)) {
    inspected.push(dir);
    let workspace;
    // An unrelated ancestor's manifest may be malformed.
    try { workspace = patchManifest(dir); } catch { continue; }
    if (!workspace.workspaces) continue;
    const member = path.relative(dir, root).split(path.sep).join("/");
    const matches = (negated: boolean) => workspace.workspaces!.some(pattern => pattern.startsWith("!") === negated && path.matchesGlob(member, path.posix.normalize(pattern.slice(+negated)).replace(/\/$/, "")));
    if (matches(false) && !matches(true)) roots.push(workspace);
    break;
  }
  // A member may list the root's patch file again; patch-package series files stay distinct.
  const patches = new Map<string, { name: string; file: string; bytes: Buffer }>();
  for (const { dir, json } of roots)
    for (const [name, patch] of appPatchEntries(dir, json)) {
      const file = path.resolve(dir, patch.file);
      patches.set(`${name}\0${file}`, { name, file, bytes: patch.bytes });
    }
  return { roots: roots.map(({ dir }) => dir), manifests: inspected.flatMap(dir => ["package.json", "pnpm-workspace.yaml"].map(name => path.join(dir, name))), patches: [...patches].sort(([a], [b]) => a < b ? -1 : 1).map(([, patch]) => patch) };
}
export function nativePackages(root: string, { applyExcludes = true, probeWorklets = false } = {}): NativePackage[] {
  assertEnrichedHtmlPins(root);
  const installed = installedPackages(root);
  prepareNativePatches(root, installed);
  if (projectPlatform(root) === "windows") return windowsNativePackages(root, installed);
  const rootOf = (name: string) => installed.find(pkg => pkg.name === name)?.root;
  const [macOS, expoCore] = [rootOf("react-native-macos"), rootOf("expo-modules-core")];
  if (macOS && expoCore) {
    const copy = desktopCopy(root, "expo-modules-core", expoCore, installed);
    removeExpoApplicationAlias(macOS, copy);
    patchExpoComputerName(copy);
  }
  const excluded: string[] = ["app.json", "desktop.config.json"].some(file => existsSync(path.join(root, file)))
    ? readAppConfig(root).expo?.autolinking?.exclude ?? [] : [];
  if (!applyExcludes) {
    const appRequire = createRequire(path.join(root, "package.json"));
    // Nitro can resolve Worklets from a parent workspace even without a manifest edge.
    for (const name of probeWorklets ? [...excluded, "react-native-worklets"] : excluded) {
      if (installed.some(pkg => pkg.name === name)) continue;
      const file = appRequire.resolve.paths(name)?.map(base => path.join(base, name, "package.json")).find(file => existsSync(file));
      if (!file) continue;
      const json = readJson(file);
      installed.push({ name: json.name, root: realpathSync(path.dirname(file)), json });
    }
    installed.sort((a, b) => a.name.localeCompare(b.name));
  }
  // Host/CNG code can change the native ABI without adding a TurboModule.
  // Fold it into the mandatory app module's compatibility signature for Go.
  const adapters = installed.filter(pkg => ["@legendapp/spark-desktop-host", "@legendapp/spark-desktop-config"].includes(pkg.name))
    .map(pkg => hashFiles(pkg.root, ["package.json", "AppDelegate.mm", "SparkCustomize.mm", ...readdirSync(pkg.root).filter(name => name.endsWith(".cjs"))], false, [], true)).join(":");
  const patches = appPatchFiles(root).patches;
  const fold = (name: string, signature: string) => {
    if (name === "@legendapp/spark-desktop-app") return digest(signature + adapters);
    const suffix = patches.filter(patch => patch.name === name).map(patch => createHash("sha256").update(patch.bytes).digest("hex")).join("");
    return suffix ? digest(signature + suffix) : signature;
  };
  return installed.filter(pkg => !applyExcludes || !excluded.includes(pkg.name))
    .filter(
      (pkg) =>
        pkg.json.codegenConfig ||
        pkg.json.spark?.nativeModules ||
        readdirSync(pkg.root).some(
          (name) =>
            name.endsWith(".podspec") || name === "expo-module.config.json",
        ),
    )
    .map((pkg) => ({
      ...pkg,
      sdk: pkg.json.spark?.sdk === true || ["@react-native-async-storage/async-storage", "react-native-webview", "@op-engineering/op-sqlite", "@react-native-runtimes/core", "react-native-nitro-modules"].includes(pkg.name),
      requires: pkg.json.spark?.requires ?? [],
      signature: fold(pkg.name, hashFiles(pkg.root, [
        "package.json",
        "ios",
        "macos",
        "apple",
        "cpp",
        "src",
        "common", "nitrogen/generated", "nitro.json",
        "expo-module.config.json",
        "react-native.config.js",
        ...(pkg.name === "react-native-enriched-markdown" ? ["ratex-version.json"] : []),
        ...readdirSync(pkg.root).filter((name) => name.endsWith(".podspec")),
      ], false, pkg.name === "react-native-enriched-markdown"
        // Postinstall restores these assets; their pinned manifests are hashed above.
        ? ["cpp/highlight/vendor/grammars", "cpp/highlight/vendor/tree-sitter", "ios/vendor"] : [], true)),
    }));
}
export function dependencyStamp(root: string) {
  return hashFiles(root, [
    "package.json",
    "bun.lock",
    "package-lock.json",
    "yarn.lock",
    "pnpm-lock.yaml",
    "app.json",
    "desktop.config.json",
    "app.config.js",
    "app.config.ts",
    "metro.config.js",
    "react-native.config.js",
  ]);
}
// CocoaPods skips a pod whose podspec lists platforms without macOS, but codegen still registers
// the library's components and modules, mapping them to classes that were never built.
export function lacksMacOSPod(pkg: Package) {
  if (!pkg.json.codegenConfig || ["react-native", "react-native-macos"].includes(pkg.name)) return false;
  const specs = readdirSync(pkg.root).filter(name => name.endsWith(".podspec")).map(name => readFileSync(path.join(pkg.root, name), "utf8"));
  return specs.length > 0 && specs.every(spec => {
    // `s.platform = :ios, '13.4'` or `s.platforms = { :ios => ..., osx: ... }`; a computed value proves nothing.
    const platforms = spec.match(/\.platforms?\s*=\s*(\{[^}]*\}|.*)/)?.[1] ?? "";
    return /\b(ios|tvos|visionos)\b/.test(platforms) && !/\b(osx|macos)\b/.test(platforms) && !/\.(osx|macos)\./.test(spec);
  });
}
export function selection(
  packages: NativePackage[],
  used: Set<string>,
  include: string[] = [],
  excluded: string[] = [],
) {
  const selected = new Set([
    ...packages.filter((p) => !p.sdk).map((p) => p.name),
    ...used,
    ...include,
  ].filter(name => !excluded.includes(name)));
  const reasons: Record<string, string> = {};
  for (const pkg of packages)
    if (selected.has(pkg.name))
      reasons[pkg.name] = include.includes(pkg.name)
        ? "explicit include"
        : pkg.sdk
          ? "reachable production import"
          : "conservative native dependency";
  let changed = true;
  while (changed) {
    changed = false;
    for (const pkg of packages.filter((p) => selected.has(p.name))) {
      const nativeDeps = [
        ...pkg.requires,
        ...Object.keys({
          ...pkg.json.dependencies,
          ...Object.fromEntries(Object.entries(pkg.json.peerDependencies ?? {}).filter(([name]) => !pkg.json.peerDependenciesMeta?.[name]?.optional)),
        }).filter((n) => packages.some((p) => p.name === n)),
      ];
      for (const name of nativeDeps) {
        if (!packages.some((p) => p.name === name))
          throw new Error(
            `${pkg.name} requires missing native package ${name}`,
          );
        if (excluded.includes(name)) continue;
        if (!selected.has(name)) {
          selected.add(name);
          reasons[name] = `native dependency of ${pkg.name}`;
          changed = true;
        }
      }
    }
  }
  for (const name of include)
    if (!packages.some((p) => p.name === name))
      throw new Error(`Explicit native include is not installed: ${name}`);
  return {
    included: packages.filter((p) => selected.has(p.name)),
    excluded: packages.filter((p) => !selected.has(p.name)),
    reasons,
  };
}
export function hostSourceSignature(root: string) {
  return digest(JSON.stringify(installedPackages(root)
    .filter(pkg => ["@legendapp/spark-desktop-host", "@legendapp/spark-desktop-config"].includes(pkg.name))
    .map(pkg => [pkg.name, hashFiles(pkg.root, ["package.json", "AppDelegate.mm", "SparkCustomize.mm", "windows", ...readdirSync(pkg.root).filter(file => file.endsWith(".cjs"))])])));
}
// CocoaPods lists each native source in the generated project, so adding or
// removing one (not editing it) requires pod install.
function nativeSourceNames(root: string) {
  return ["macos", "ios", "cpp", "common"].filter(directory => existsSync(path.join(root, directory)))
    .flatMap(directory => readdirSync(path.join(root, directory), { recursive: true }).map(name => path.join(directory, String(name)))).sort();
}
function patchedSourceList(text: string) {
  let files;
  // Until the package manager rejects a malformed patch, any edit to it may change the source list.
  try { files = parsePatch(text); } catch { return [text]; }
  return [
    ...files.filter(file => file.oldFileName === "/dev/null" || file.newFileName === "/dev/null").map(file => `${file.oldFileName}\0${file.newFileName}`),
    // parsePatch skips Git's extended headers, which a hunk line cannot resemble.
    ...text.match(/^(?:rename|copy) (?:from|to) .*$/gm) ?? [],
  ];
}
export function nativePreparationInputs(root: string, packages: NativePackage[]) {
  const patches = appPatchFiles(root).patches;
  return {
    config: readAppConfig(root),
    packages: packages.map((p) => [
      p.name,
      // CocoaPods records physical source paths, even for identical packages.
      p.root,
      digest(hashFiles(p.root, [
        "package.json",
        p.json.codegenConfig?.jsSrcsDir ?? "src",
        ...readdirSync(p.root).filter((name) => name.endsWith(".podspec")),
      ]) + JSON.stringify(nativeSourceNames(p.root))
        // A patch can add, delete or rename a source outside those directories, such as react-native-macos's React/.
        + patches.filter(patch => patch.name === p.name).flatMap(patch => patchedSourceList(patch.bytes.toString())).map(file => `\0${file}`).join("")),
    ] as const),
    plugin: hostSourceSignature(root),
  };
}
export function nativePreparationFingerprint(root: string, packages: NativePackage[]): string {
  return digest(JSON.stringify(nativePreparationInputs(root, packages)));
}
export function nativeProjectFingerprint(inputs: ReturnType<typeof nativePreparationInputs>, packages: NativePackage[]): string {
  return digest(JSON.stringify({
    config: inputs.config,
    plugin: inputs.plugin,
    packages: packages.map(p => [p.name, p.root, hashFiles(p.root, ["package.json"])]),
  }));
}
export function localSigningIdentity(root: string, mode: string): string {
  if (mode !== "dev") return "-";
  const file = stateFile(root, "settings.json");
  const identity = existsSync(file) ? readJson(file).macOSDevelopmentIdentity : undefined;
  if (identity === undefined) return "-";
  if (typeof identity !== "string" || !identity.trim() || identity.startsWith("-"))
    throw new Error("macOSDevelopmentIdentity must name a signing certificate or its SHA-1 fingerprint");
  return identity;
}
// The contents of every file that Spark's or the app's patches or Spark's macOS edits change. Module signatures miss most of
// them, and a reinstall can bring back original files without changing a version.
export function patchedContents(root: string, installed: Package[], platform: DesktopPlatform) {
  const copies = desktopPackages(root, platform);
  installed = installed.map(pkg => ({ ...pkg, root: copies.get(pkg.root) ?? pkg.root }));
  const files = new Map<string, Set<string>>();
  const add = (name: string, names: string[]) => files.set(name, new Set([...files.get(name) ?? [], ...names]));
  const patched = (text: string) => [...text.matchAll(/^(?:---|\+\+\+) (?:[ab]\/)?([^\t\r\n]+)/gm)].map(match => match[1]!).filter(name => name !== "/dev/null");
  if (platform === "macos") for (const [name, names] of Object.entries(macOSEditedFiles)) add(name, names);
  for (const { name, bytes } of appPatchFiles(root).patches) add(name, patched(bytes.toString()).map(file => file.replace(`node_modules/${name}/`, "")));
  for (const pkg of installed) {
    for (const receipt of [".spark-base.patch", ".spark-required.patch"]) {
      const own = path.join(pkg.root, receipt);
      if (existsSync(own)) add(pkg.name, patched(readFileSync(own, "utf8")));
    }
  }
  return installed.flatMap(pkg => files.has(pkg.name) ? [[pkg.name, hashFiles(pkg.root, [...files.get(pkg.name)!], false, [], true)]] : []);
}
/** MSBuild properties of a release. */
export const windowsReleaseSettings = [
  // Spark bundles the JavaScript itself, from the graph that chose the native modules.
  "UseBundle=false",
  // Every module is a small DLL of its own, so optimizing across files gains little and makes linking take minutes.
  "WholeProgramOptimization=false",
];

export function windowsIconFile(root: string, expo: any): string | undefined {
  const icon = expo.extra?.spark?.windows?.icon ?? expo.icon;
  if (icon === undefined) return undefined;
  const file = path.resolve(root, icon);
  if (!/\.(?:png|ico)$/i.test(file) || !existsSync(file)) throw new Error(`The app's icon must be an existing PNG or ICO file: ${icon}`);
  return file;
}

export function runtimeFor(
  root: string,
  packages: NativePackage[],
  mode: string,
): Runtime {
  const platform = projectPlatform(root);
  const modules = Object.fromEntries(
    packages.map((p) => [p.name, p.signature]),
  );
  const installed = installedPackages(root);
  const pins = installed
    .filter((p) =>
      [
        "react",
        "react-native",
        "react-native-macos",
        "react-native-windows",
        "expo",
        "@legendapp/spark-desktop-host",
        "@legendapp/spark-desktop-config",
      ].includes(p.name),
    )
    .map((p) => [p.name, p.json.version]);
  const config = readAppConfig(root);
  const customize = config.expo?.extra?.spark?.customize;
  return {
    schema: 1,
    framework: VERSION,
    patchSourceSHA: patchSourceSHA(root),
    platform,
    arch: architecture(platform),
    mode,
    modules,
    fingerprint: digest(
      JSON.stringify({
        arch: architecture(platform),
        // Rebuild cached hosts generated before canonical plist restoration.
        ...(platform === "macos" ? { nativeMetadataVersion: 1 } : {}),
        ...(platform === "macos" && mode === "dev" ? { developmentIdentity: localSigningIdentity(root, mode) } : {}),
        // sourceMap: Release bundles keep line info in main.jsbundle.map beside the app.
        ...(platform === "macos" && mode === "release" ? { releaseSettings: macOSReleaseSettings, sourceMap: true } : {}),
        ...(platform === "windows" && mode === "release" ? { releaseSettings: windowsReleaseSettings, outputDirectory: "SparkApp", icon: hashFiles(root, [windowsIconFile(root, config.expo)].flatMap(file => file ? [path.relative(root, file)] : [])) } : {}),
        ...(platform === "macos" && macOSSourcePathSettings(root, mode).length ? { sourcePaths: "relative" } : {}),
        modules,
        patched: patchedContents(root, installed, platform),
        pins,
        config,
        customize: platform === "macos" && mode === "release" && customize ? {
          source: hashFiles(path.resolve(root, customize.sourceRoot ?? "."), customize.files),
          project: hashFiles(root, ["package.json", entryFile(root), ...readdirSync(root).filter(file => /(?:config\.|^\.babelrc)/.test(file))]),
          tooling: hashFiles(import.meta.dirname, [...readdirSync(import.meta.dirname).filter(file => file.startsWith("customize-")), "js-runtime.cjs", "runtime-bootstrap.sh", "runtime-downloads.tsv"]),
          ai: digest(readFileSync(createRequire(createRequire(path.join(root, "package.json")).resolve("@legendapp/spark/ai")).resolve("@legendapp/spark-ai/src/invocation-command.cjs"), "utf8")),
        } : undefined,
        helpers: resolveHelpers(root, readAppConfig(root).expo?.extra?.spark?.helpers, platform).map(helper => ({ name: helper.name, contents: hashFiles(root, helper.files), modes: helper.modes, directories: helper.directories })),
        adapter: hostSourceSignature(root),
      }),
    ),
  };
}
export function incompatible(
  runtime: Runtime,
  required: NativePackage[],
  platform: DesktopPlatform = "macos",
): string[] {
  if (
    runtime.schema !== 1 ||
    runtime.framework !== VERSION ||
    runtime.arch !== architecture(platform) ||
    runtime.platform !== platform
  )
    return ["framework runtime version/platform mismatch"];
  return required
    .filter((pkg) => runtime.modules[pkg.name] !== pkg.signature)
    .map((pkg) => pkg.name);
}

export function goConfigurationIssues(config: any): string[] {
  const expo = config.expo ?? config;
  const issues: string[] = [];
  if (expo.scheme || expo.extra?.spark?.documentTypes?.length)
    issues.push("URL schemes and document associations require a custom runtime");
  if (expo.extra?.spark?.menuBarOnly) issues.push("Menu-bar-only activation requires a custom runtime");
  if (expo.extra?.spark?.customize) issues.push("Customizable apps require a custom release runtime");
  if (expo.extra?.spark?.updates) issues.push("Update feed configuration requires a custom runtime");
  if (Object.keys(expo.extra?.spark?.helpers ?? {}).length) issues.push("Bundled helpers require a custom runtime");
  if (expo.extra?.spark?.customRuntime)
    issues.push("app configuration requires a custom runtime");
  if (
    (expo.plugins ?? []).some(
      (plugin: any) =>
        !["@legendapp/spark-desktop-config", "@legendapp/spark/config-plugin"].includes(Array.isArray(plugin) ? plugin[0] : plugin),
    )
  )
    issues.push("additional configuration plugins require a custom runtime");
  if (
    Object.keys(expo.macos ?? {}).some(
      (key) => !["bundleIdentifier", "version", "buildNumber", "infoPlist"].includes(key),
    )
  )
    issues.push("macOS native configuration requires a custom runtime");
  if (
    Object.keys(expo.macos?.infoPlist ?? {}).some(
      (key) => key !== "CFBundleName",
    )
  )
    issues.push(
      "app-specific Info.plist configuration requires a custom runtime",
    );
  return issues;
}

export function validateBuildModules(mode: string, packages: NativePackage[]) {
  if (mode === "go" && packages.some(pkg => pkg.name === "@legendapp/spark-native-greeting" || pkg.json.spark?.testOnly))
    throw new Error("Build the Spark Runner from the clean SDK starter, not a custom-module test fixture.");
  if (mode === "release" && packages.some(pkg => pkg.json.spark?.testOnly))
    throw new Error("Test-only native modules cannot be included in distribution builds.");
}

export function projectEnvironment(root: string): Record<string, string> {
  const file = path.join(root, "app.json");
  // Explicit `spark open /path/App.app` also works outside a project.
  if (!existsSync(file) && !existsSync(path.join(root, "desktop.config.json"))) return {};
  const config = readAppConfig(root).expo ?? {};
  const projectId = config.extra?.spark?.projectId ?? config.macos?.bundleIdentifier;
  if (typeof projectId !== "string" || !projectId.length || projectId.length > 200)
    throw new Error("Set extra.spark.projectId to a stable project identifier before launching the Spark Runner.");
  return {
    SPARK_WINDOW_CONFIG: JSON.stringify(nativeWindowOptions(config.extra?.spark?.window ?? {})),
    SPARK_PROJECT_ID: projectId,
    ...(typeof config.macos?.bundleIdentifier === "string" ? { SPARK_PROJECT_BUNDLE_IDENTIFIER: config.macos.bundleIdentifier } : {}),
    SPARK_PROJECT_NAME: typeof config.name === "string" ? config.name : path.basename(root),
    SPARK_PROJECT_VERSION: typeof config.version === "string" ? config.version : "0.0.0",
  };
}

function windowsNativePackages(root: string, installed: Package[]): NativePackage[] {
  const direct = readJson(path.join(root, "package.json")).dependencies ?? {};
  const supported = (pkg: Package) => pkg.name !== "expo-desktop-template-bare-minimum" && (existsSync(path.join(pkg.root, "windows")) ||
    ["react-native", "react-native-windows", "@legendapp/spark-desktop-host", "@legendapp/spark-desktop-app", "@legendapp/spark-desktop-windows", "@legendapp/spark-desktop-shortcuts", "@legendapp/spark-native-menu", "@legendapp/spark-updates"].includes(pkg.name));
  const explicitlyExcluded = isUniversal(root) ? readAppConfig(root).expo?.autolinking?.exclude ?? [] : [];
  for (const pkg of installed) {
    const platformAdapter = isUniversal(root) && ["src/index.windows.ts", "src/index.windows.tsx"].some(file => existsSync(path.join(pkg.root, file)));
    if (!platformAdapter && !explicitlyExcluded.includes(pkg.name) && direct[pkg.name] && pkg.name !== "expo" && !supported(pkg) && (pkg.json.codegenConfig || pkg.json.spark?.nativeModules || readdirSync(pkg.root).some(name => name.endsWith(".podspec") || name === "expo-module.config.json"))) {
      throw new Error(`${pkg.name} has no Windows implementation. Remove it from this Windows development app until it is ported.`);
    }
  }
  const adapter = installed.filter(pkg => ["@legendapp/spark-desktop-host", "@legendapp/spark-desktop-config"].includes(pkg.name))
    .map(pkg => hashFiles(pkg.root, ["package.json", "windows", "required", ...readdirSync(pkg.root).filter(name => name.endsWith(".cjs"))], true, [], true)).join(":");
  const versions = installed.filter(pkg => ["react", "expo", "react-native", "react-native-windows"].includes(pkg.name)).map(pkg => [pkg.name, pkg.json.version]);
  return installed.filter(supported).map(pkg => ({ ...pkg,
    sdk: pkg.json.spark?.sdk === true || pkg.name === "@react-native-async-storage/async-storage", requires: pkg.json.spark?.requires ?? [],
    signature: digest(hashFiles(pkg.root, ["package.json", "windows", "src", "cpp", "common", "react-native.config.js"], true, [], true) + (pkg.name === "@legendapp/spark-desktop-host" ? adapter + JSON.stringify(versions) : "")),
  }));
}
