import { ensurePatchRegistry } from "@legendapp/spark-desktop-config/patch-registry.cjs";
import { which, nodeCommand } from "./process.ts";
import { applyRequiredPatch } from "@legendapp/spark-desktop-config/native-patches.cjs";
import { copyHelpers } from "./helpers.ts";
import { registerWindowsAssociations } from "./windows-associations.ts";
import { checkExpoDesktopNode } from "./expo-node.ts";
import { compileWindowsBundle, completeWindowsApp, copyWindowsProduct, replaceWindowsBuild, visualRuntimeFolder, windowsBundle, windowsExecutable, windowsFileName, windowsSourcePathEnvironment, writeWindowsResources } from "./windows-release.ts";
import { artifactHash, byteHash, readMap, releaseMapName } from "./artifacts.ts";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { WindowsArchitecture } from "./platform.ts";
import { run } from "./commands.ts";
import { prepareConfig, nativePackages, runtimeFor, stateFile, readJson, writeJson, validateBuildModules, goConfigurationIssues, readAppConfig, digest, hashFiles, windowsReleaseSettings, type NativePackage, type Runtime } from "./project.ts";
import { assertNativePatchPreflight } from "./native-patch-preflight.ts";

export async function preserveWindowsBuildOutputs(root: string, prepare: () => Promise<void>) {
  const windows = path.join(root, "windows");
  const solution = path.join(windows, "MyApp.sln");
  if (existsSync(solution) && !/MyApp\.vcxproj/i.test(readFileSync(solution, "utf8"))) {
    throw new Error("windows/MyApp.sln is missing MyApp.vcxproj. Restore the project reference, or move windows/ aside and retry to generate a fresh solution.");
  }
  const outputs: string[] = [];
  function visit(directory: string) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (entry.isDirectory() && entry.name !== "node_modules") {
        const file = path.join(directory, entry.name);
        if (/^(arm64|x64|x86|win32)$/i.test(entry.name)) outputs.push(file);
        else visit(file);
      }
    }
  }
  if (existsSync(windows)) visit(windows);
  const moved: { source: string; saved: string }[] = [];
  let temporary: string | undefined;
  try {
    if (outputs.length) {
      const parent = stateFile(root, "prebuild-cache");
      mkdirSync(parent, { recursive: true });
      temporary = mkdtempSync(path.join(parent, "windows-"));
      for (const source of outputs) {
        const saved = path.join(temporary, String(moved.length));
        renameSync(source, saved);
        moved.push({ source, saved });
      }
    }
    // Expo beta scans existing output folders as templates, including .Xaml directories.
    await prepare();
  } finally {
    for (const { source, saved } of moved) renameSync(saved, source);
    if (temporary) rmSync(temporary, { recursive: true });
  }
}
type NativeSelection = { included: NativePackage[]; excluded: NativePackage[] };
export type WindowsBuild = { app: string; runtime: Runtime; releaseArtifacts?: { appHash: string; mapHash: string } };

export async function prepareWindows(root: string, mode: "go" | "dev" | "release", chosen?: NativeSelection) {
  await ensurePatchRegistry(root);
  assertNativePatchPreflight(root);
  await checkExpoDesktopNode(root);
  prepareConfig(root);
  applyRequiredPatch(root, "react-native-windows", "0.83.2");
  const { included: packages, excluded } = chosen ?? { included: nativePackages(root), excluded: [] };
  validateBuildModules(mode, packages);
  if (mode === "go") {
    const issues = goConfigurationIssues(readAppConfig(root));
    if (issues.length) throw new Error(`Build the Spark Runner from a generic SDK starter: ${issues.join("; ")}`);
  }
  const runtime = runtimeFor(root, packages, mode);
  writeJson(stateFile(root, "windows-build-input.json"), runtime);
  writeJson(stateFile(root, "native-selection.json"), { included: packages.map(pkg => ({ name: pkg.name, root: pkg.root })), excluded: excluded.map(pkg => pkg.name) });
  const manifest = readFileSync(path.join(root, "package.json"), "utf8");
  try {
    await preserveWindowsBuildOutputs(root, async () => {
      await run(root, nodeCommand(root, "expo-desktop", "expo-desktop", ["prebuild", "--platform", "windows", "--template", "expo-desktop-template-bare-minimum@55.83.10", "--no-install"]), { env: { CI: "1" }, capture: true });
    });
    // The beta template expands all-platform dependencies. Keep the consumer's installed graph.
  } finally {
    writeFileSync(path.join(root, "package.json"), manifest);
  }
  return runtime;
}
/** Generates the native project and compiles it. Returns the folder with the program MSBuild made. */
async function compileWindows(root: string, mode: "go" | "dev" | "release", chosen?: NativeSelection) {
  const runtime = await prepareWindows(root, mode, chosen);
  const release = mode === "release", configuration = release ? "Release" : "Debug";
  const target = runtime.arch === "arm64" ? "ARM64" : "x64";
  if (release) {
    await writeWindowsResources(root, readAppConfig(root).expo);
    // MSBuild adds to its output and never takes away what no longer belongs to the app.
    for (const product of windowsProducts(root, runtime.arch, configuration)) rmSync(path.dirname(product), { recursive: true, force: true });
  }
  // RNW invokes x64 MSBuild even on ARM64 hosts. Match its compiler host to avoid
  // falling back to x86 and exhausting address space while loading large PCHs.
  const properties = ["PreferredToolArchitecture=x64", ...(release ? windowsReleaseSettings : [])].join(",");
  await run(root, nodeCommand(root, "react-native", "react-native", ["run-windows", ...(release ? ["--release"] : []), "--arch", target, "--msbuildprops", properties, "--no-packager", "--no-launch", "--no-deploy", "--no-telemetry", "--logging", "--buildLogDirectory", stateFile(root, "logs/msbuild")]), {
    capture: true, ...(release ? { env: windowsSourcePathEnvironment(root), label: `Building release runtime (${configuration}, ${runtime.arch})` } : {}),
  });
  const packages = chosen?.included ?? nativePackages(root);
  if (runtimeFor(root, packages, mode).fingerprint !== runtime.fingerprint) throw new Error("Native inputs changed during the build. Retry; no Windows runtime was registered.");
  const products = windowsProducts(root, runtime.arch, configuration);
  if (products.length !== 1) throw new Error(`Expected one Windows ${configuration}/${target} MyApp.exe; found ${products.length}. Inspect .spark/logs.`);
  return { product: path.dirname(products[0]!), runtime };
}

function windowsProducts(root: string, arch: WindowsArchitecture, configuration: "Debug" | "Release") {
  const windows = path.join(root, "windows"), products: string[] = [];
  function visit(dir: string) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory() && !["Generated Files", "node_modules", "packages"].includes(entry.name)) visit(file);
      else if (entry.isFile() && isWindowsProduct(path.relative(windows, file), arch, configuration)) products.push(file);
    }
  }
  if (existsSync(windows)) visit(windows);
  return products;
}

export async function buildWindows(root: string, mode: string, force: boolean, analyze?: () => Promise<NativeSelection>): Promise<WindowsBuild> {
  if (mode !== "go" && mode !== "dev" && mode !== "release") throw new Error("Windows has no preview builds. Use spark build for a release or spark build --dev for development.");
  await ensurePatchRegistry(root);
  assertNativePatchPreflight(root);
  if (process.platform !== "win32") throw new Error("Windows native builds require Windows x64 or ARM64. Project generation and Metro bundle checks can run on macOS.");
  for (const tool of ["node", "pwsh.exe", "dotnet.exe"]) if (!which(tool)) throw new Error(`Missing ${tool}. See docs/windows-slice.md for the Windows native prerequisites.`);
  if (mode === "release") return buildWindowsRelease(root, force, await analyze!());
  const expected = runtimeFor(root, nativePackages(root), mode);
  const record = stateFile(root, `${mode}-build.json`);
  if (!force && existsSync(record)) {
    const old = readJson(record);
    if (old.runtime.arch === expected.arch && old.runtime.fingerprint === expected.fingerprint && existsSync(path.join(old.app, "MyApp.exe"))) { if (mode === "dev") await registerWindowsAssociations(root, old.app); return old; }
  }
  const { product, runtime } = await compileWindows(root, mode);
  const app = stateFile(root, `products/${runtime.arch}/${mode}/SparkWindows`), pending = `${app}.pending`;
  rmSync(pending, { recursive: true, force: true });
  mkdirSync(path.dirname(pending), { recursive: true });
  cpSync(product, pending, { recursive: true });
  copyHelpers(root, pending, readAppConfig(root).expo.extra?.spark?.helpers, "windows");
  writeJson(path.join(pending, "spark-runtime.json"), runtime);
  rmSync(app, { recursive: true, force: true });
  // Copy only after a complete build, keeping Go and dev products independent.
  renameSync(pending, app);
  const result = { app, runtime };
  writeJson(record, result);
  if (mode === "dev") await registerWindowsAssociations(root, app);
  console.log(`Built ${app}`);
  return result;
}

/** A folder that runs on any PC with the same kind of processor, without Metro, and names nothing of this one. */
async function buildWindowsRelease(root: string, force: boolean, chosen: NativeSelection): Promise<WindowsBuild> {
  const { expo } = readAppConfig(root), name = windowsFileName(expo.name ?? path.basename(root));
  const native = runtimeFor(root, chosen.included, "release"), arch = native.arch;
  const analysis = stateFile(root, "analysis");
  const runtime = { ...native, fingerprint: digest(native.fingerprint + hashFiles(analysis, ["app.js", "assets"])) };
  const target = stateFile(root, `products/windows-${arch}/release`), app = path.join(target, name);
  const record = stateFile(root, "release-build.json"), nativeRecord = stateFile(root, `windows-${arch}-native.json`);
  const previous = !force && existsSync(record) ? readJson(record) as WindowsBuild : undefined;
  if (previous?.app === app && previous.runtime.fingerprint === runtime.fingerprint && releaseArtifactsMatch(previous)) {
    console.log(`Reusing ${app}`);
    return previous;
  }
  // JavaScript is only a file beside the program, so a change of it alone compiles nothing native.
  let compiled: { fingerprint: string; product: string; hash: string } | undefined = !force && existsSync(nativeRecord) ? readJson(nativeRecord) : undefined;
  if (compiled?.fingerprint === native.fingerprint && existsSync(compiled.product) && artifactHash(compiled.product) === compiled.hash) console.log("Reusing the native release build.");
  else {
    rmSync(nativeRecord, { force: true });
    const { product } = await compileWindows(root, "release", chosen);
    compiled = { fingerprint: native.fingerprint, product, hash: artifactHash(product) };
    writeJson(nativeRecord, compiled);
  }
  const staging = `${target}.staging`, staged = path.join(staging, name);
  rmSync(staging, { recursive: true, force: true });
  try {
    copyWindowsProduct(compiled.product, staged, name);
    if (!windowsExecutable(staged)) throw new Error(`The build left no program for ${name}. Inspect .spark/logs.`);
    rmSync(path.join(staged, "Bundle"), { recursive: true, force: true });
    if (existsSync(path.join(analysis, "assets"))) cpSync(path.join(analysis, "assets"), path.join(staged, "Bundle"), { recursive: true });
    mkdirSync(path.join(staged, "Bundle"), { recursive: true });
    cpSync(path.join(analysis, "app.js"), path.join(staged, "Bundle", windowsBundle));
    const map = await compileWindowsBundle(root, staged, arch, path.join(analysis, "app.map"), stateFile(root, "hermes"));
    writeFileSync(path.join(staging, releaseMapName), map, { mode: 0o600 });
    const redistributable = await visualRuntimeFolder(root, arch);
    completeWindowsApp(staged, arch, { runtime: redistributable });
    copyHelpers(root, staged, expo.extra?.spark?.helpers, "windows");
    writeJson(path.join(staged, "spark-runtime.json"), runtime);
    const result = { app, runtime, releaseArtifacts: { appHash: artifactHash(staged), mapHash: byteHash(map) } };
    await replaceWindowsBuild(staging, target, name);
    writeJson(record, result);
    console.log(`Built ${app}`);
    return result;
  } finally { rmSync(staging, { recursive: true, force: true }); }
}

export function releaseArtifactsMatch({ app, releaseArtifacts }: WindowsBuild): boolean {
  if (!releaseArtifacts || !existsSync(app)) return false;
  const map = readMap(path.join(path.dirname(app), releaseMapName));
  return !!map && byteHash(map) === releaseArtifacts.mapHash && artifactHash(app) === releaseArtifacts.appHash;
}

export function isWindowsProduct(relativeFile: string, arch: WindowsArchitecture, configuration: "Debug" | "Release"): boolean {
  const parts = relativeFile.toLowerCase().split(/[\\/]/);
  const architectureIndex = parts.indexOf(arch);
  return parts.at(-1) === "myapp.exe" && architectureIndex >= 0 && parts.indexOf(configuration.toLowerCase(), architectureIndex + 1) > architectureIndex;
}
