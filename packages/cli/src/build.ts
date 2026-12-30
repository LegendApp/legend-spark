import { artifactHash, byteHash, readMap, releaseMapName } from "./artifacts.ts";
import { autolinkingRoot, desktopSearchPath } from "@legendapp/spark-desktop-config/desktop-packages.cjs";
import { prepareMacOSDependencies } from "@legendapp/spark-desktop-config/macos-dependencies.cjs";
import { ensurePatchRegistry } from "@legendapp/spark-desktop-config/patch-registry.cjs";
import { restoreNativeMetadata } from "./native-metadata.ts";
import { assertNativePatchPreflight } from "./native-patch-preflight.ts";
import { missingNativeFrameworks, preparationChanges, preserveMacOSPods, type NativePreparation } from "./native-preparation.ts";
import { prepareCustomizeArtifacts } from "./customize-artifacts.ts";
import { macOSReleaseSettings, macOSSourcePathSettings } from "./macos-release.ts";
import { checkReleaseTestDriver } from "./release-driver.ts";
import { macOSXcodeArchitecture, projectPlatform } from "./platform.ts";
import { isUniversal, isExpoProject } from "@legendapp/spark-desktop-config/config.cjs";
import { buildWindows, releaseArtifactsMatch, type WindowsBuild } from "./windows.ts";
import { copyHelpers } from "./helpers.ts";
import { expoNativePlan, requiredPod } from "./expo-native-modules.ts";
import { selectAppEntry } from "./app-entry-selection.cjs";
import { lacksMacOSPod, readAppConfig } from "./project.ts";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  readdirSync,
  rmSync,
  writeFileSync,
  openSync,
  closeSync,
} from "node:fs";
import path from "node:path";
import { readRuntime, registerRuntime } from "./local.ts";
import { publishDirectory } from "./publish-directory.ts";
import { binary, doctor, run } from "./commands.ts";
import {
  prepareConfig,
  entryFile,
  digest,
  hashFiles,
  nativePreparationInputs,
  nativeProjectFingerprint,
  localSigningIdentity,
  nativePackages,
  readJson,
  runtimeFor,
  selection,
  stateFile,
  writeJson,
  validateBuildModules,
  goConfigurationIssues,
  type NativePackage,
  type Runtime,
} from "./project.ts";

const workletsName = "react-native-worklets";
const workletsPods = new Set(["RNWorklets"]);

function requiredReasons(name: string, used: Set<string>, include: string[], includedPackages: NativePackage[]) {
  const reasons: string[] = [];
  if (used.has(name)) reasons.push("used by the production bundle");
  if (include.includes(name)) reasons.push("explicit native include");
  for (const included of includedPackages) {
    if (included.requires.includes(name)) reasons.push(`required by included ${included.name} (spark.requires)`);
    if (Object.hasOwn(included.json.dependencies ?? {}, name) && !Object.hasOwn(included.json.optionalDependencies ?? {}, name))
      reasons.push(`required by included ${included.name} (dependencies)`);
    if (Object.hasOwn(included.json.peerDependencies ?? {}, name) && !included.json.peerDependenciesMeta?.[name]?.optional)
      reasons.push(`required by included ${included.name} (peerDependencies)`);
    if (name === workletsName) {
      const pod = requiredPod(included, workletsPods);
      if (pod) reasons.push(pod);
    }
  }
  return reasons;
}

/** Source maps name files with either slash on Windows. */
const slashes = (file: string) => path.sep === "\\" ? file.replaceAll("\\", "/") : file;

export async function analyze(root: string, mode: "release" | "preview" = "release") {
  await ensurePatchRegistry(root);
  assertNativePatchPreflight(root);
  const platform = projectPlatform(root), macOS = platform === "macos";
  const config = readAppConfig(root);
  const include: string[] = config.expo?.extra?.spark?.include ?? [];
  const explicitExcluded: string[] = config.expo?.autolinking?.exclude ?? [];
  const customize = !!config.expo?.extra?.spark?.customize;
  const excludeWorklets = explicitExcluded.includes(workletsName);
  const forceWorklets = include.includes(workletsName);
  const autoWorklets = macOS && mode === "release" && !customize && !excludeWorklets && !forceWorklets;
  const packages = nativePackages(root, { applyExcludes: false, probeWorklets: autoWorklets || forceWorklets });
  const installedWorklets = packages.some(pkg => pkg.name === workletsName);
  prepareConfig(root);
  const dir = stateFile(root, "analysis");
  // The Windows release ships this bundle, with its assets.
  const assets = path.join(dir, "assets");
  rmSync(assets, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const exportBundle = async (env: Record<string, string>) => run(
    root,
    [
      binary(root, "expo"),
      "export:embed",
      "--platform",
      platform,
      "--entry-file",
      // Metro resolves export entries from its server root, which can be the
      // containing workspace rather than this app's project root.
      path.resolve(root, entryFile(root)),
      "--bundle-output",
      path.join(dir, "app.js"),
      "--sourcemap-output",
      path.join(dir, "app.map"),
      ...(macOS ? [] : ["--assets-dest", assets]),
      "--dev",
      "false",
      "--minify",
      "false",
      "--max-workers",
      "2",
    ],
    { env: { CI: "1", ...env }, label: "Analyzing production JavaScript" },
  );
  const entryGraph = path.join(dir, "app-entry-graph.json");
  rmSync(entryGraph, { force: true });
  await exportBundle({
    SPARK_RUNTIME_DISCOVERY: "1", SPARK_APP_ENTRY_GRAPH: entryGraph,
    ...(autoWorklets && installedWorklets ? { SPARK_PROBE_WORKLETS: "1" } : {}),
  });
  let appEntry = selectAppEntry(macOS ? config.expo?.macos?.expoModules : true, existsSync(entryGraph) ? readJson(entryGraph) : undefined);
  const readBundleMap = () => {
    const map = readJson(path.join(dir, "app.map"));
    return { ...map, sources: (map.sources as string[]).map(slashes) };
  };
  const discovery = readBundleMap();
  const runtimeCore = packages.find(pkg => pkg.name === "@react-native-runtimes/core");
  const roots = (discovery.sources as string[]).filter(source => !source.includes("\0")).map(source => {
    const absolute = path.resolve(root, source);
    // Expo emits URL-like /node_modules and /App.tsx paths as well as absolute paths.
    return existsSync(absolute) ? absolute : path.resolve(root, source.replace(/^\//, ""));
  }).filter(source => existsSync(source)).map(source => slashes(realpathSync(source)));
  const enabled = !!runtimeCore && (discovery.sources as string[]).some(source => (source.startsWith(slashes(runtimeCore.root) + "/") || source.includes("/node_modules/@react-native-runtimes/core/")) && !source.endsWith("secondary-runtime-polyfill.js"));
  if (enabled && !(discovery.sources as string[]).some(source => ["/@legendapp/spark-cli/src/runtime-entry.cjs", "/@legendapp/spark-cli/dist/runtime-entry.cjs"].some(entry => source.endsWith(entry)))) {
    throw new Error("Runtimes requires withDesktop in metro.config.js and the worker-aware index.ts. See docs/runtimes.md migration instructions.");
  }
  const runtimeSources = path.join(dir, "runtime-sources.json");
  // Paths can be relative to the app or to a Metro server root above it.
  const sourceFile = (source: string) => {
    if (source.includes("\0")) return undefined;
    for (let base = root; ; base = path.dirname(base)) {
      const file = [path.resolve(base, source), path.resolve(base, source.replace(/^\//, ""))].find(file => existsSync(file));
      if (file || base === path.dirname(base)) return file;
    }
  };
  const selectBundle = (sources: string[], excluded: string[]) => {
    const used = new Set<string>();
    for (const source of sources) {
      const file = sourceFile(source);
      const resolved = file ? slashes(realpathSync(file)) : source;
      for (const pkg of packages) {
        // Metro's source map can contain absolute paths or project-relative node_modules paths.
        if (
          source.startsWith(slashes(pkg.root) + "/") ||
          resolved.startsWith(slashes(pkg.root) + "/") ||
          source.includes(`/node_modules/${pkg.name}/`) ||
          source.startsWith(`node_modules/${pkg.name}/`)
        )
          used.add(pkg.name);
      }
    }
    return { used, ...selection(packages, used, include, excluded) };
  };
  // Probe without Nitro's optional adapter. Real imports and native dependencies
  // still need the adapter, including imports added by the worker registry.
  const withoutWorklets = excludeWorklets ? explicitExcluded : [...explicitExcluded, workletsName];
  const workletsReason = (bundle: ReturnType<typeof selectBundle>) =>
    requiredReasons(workletsName, bundle.used, include, bundle.included)[0];
  const planWorklets = () => {
    if (!installedWorklets || !macOS) return;
    if (excludeWorklets) return { omitted: true, reason: "explicit autolinking exclusion" };
    if (forceWorklets) return { omitted: false, reason: "explicit native include" };
    if (mode !== "release") return { omitted: false, reason: "preview build" };
    if (customize) return { omitted: false, reason: "customizable apps may import Worklets" };
    const required = workletsReason(selectBundle(discovery.sources, withoutWorklets));
    return { omitted: !required, reason: required ?? "no production import or native dependency requires Worklets" };
  };
  let workletsPlan = planWorklets();
  const productionBundle = async () => {
    const excludeWorklets = workletsPlan?.omitted ?? false;
    const entry = appEntry.entry;
    writeJson(runtimeSources, {
      enabled,
      appEntry: entry,
      excludeWorklets,
      roots: roots.filter(source =>
        /\.[jt]sx?$/.test(source) && !source.endsWith(".d.ts") &&
        !source.includes("/node_modules/@react-native-runtimes/core/") &&
        (!source.includes("/node_modules/") || /["']@react-native-runtimes\/core["']/.test(readFileSync(source, "utf8")))
      ),
    });
    // Worker registrations can add imports that discovery could not see.
    const checkEntry = enabled && appEntry.managed && appEntry.entry === "direct";
    if (checkEntry) rmSync(entryGraph, { force: true });
    await exportBundle({
      SPARK_RUNTIME_SOURCES: runtimeSources,
      ...(checkEntry ? { SPARK_APP_ENTRY_GRAPH: entryGraph } : {}),
    });
    if (checkEntry) appEntry = selectAppEntry(appEntry.expoModules, existsSync(entryGraph) ? readJson(entryGraph) : undefined);
    const map = readBundleMap();
    const excluded = excludeWorklets ? withoutWorklets : explicitExcluded;
    return { map, entry, excludedNames: excluded, ...selectBundle(map.sources, excluded) };
  };
  let selected = await productionBundle();
  // Each retry restores a previously omitted integration, at most once per integration.
  while (true) {
    const required = autoWorklets && workletsPlan?.omitted && workletsReason(selected);
    if (required) workletsPlan = { omitted: false, reason: required };
    if (!required && selected.entry === appEntry.entry) break;
    selected = await productionBundle();
  }
  const { map, used, excludedNames } = selected;
  if (macOS && appEntry.managed) console.log(`App entry: ${appEntry.entry === "direct" ? "React Native AppRegistry" : "Expo"} registration (${appEntry.reason}).`);
  if (workletsPlan) console.log(`${workletsPlan.omitted ? "Omitting" : "Keeping"} Worklets: ${workletsPlan.reason}.`);
  const expoNative = !macOS ? { omitted: [], reason: "Windows builds include them" } : expoNativePlan({
    mode, appEntry, included: selected.included, include,
    customize,
  });
  // Feed the same selection to the runtime receipt, CocoaPods, codegen and cache.
  // The JS prelude still comes from expo, so only user exclusions are violations.
  const result = expoNative.omitted.length
    ? selection(packages, used, include, [...excludedNames, ...expoNative.omitted])
    : selected;
  if (expoNative.omitted.length) console.log(`Omitting Expo native modules: ${expoNative.omitted.join(", ")}.`);
  else if (macOS && mode === "release") console.log(`Keeping Expo native modules: ${expoNative.reason}.`);
  const violations = packages.filter(pkg => explicitExcluded.includes(pkg.name)).flatMap(pkg => {
    const reasons = requiredReasons(pkg.name, used, include, result.included);
    if (!reasons.length) return [];
    const names = [pkg.name];
    if (pkg.name.startsWith("@legendapp/spark-")) names.push(`@legendapp/spark/${pkg.name.slice("@legendapp/spark-".length).replace(/^desktop-/, "")}`);
    const importedFrom = (map.sources as string[]).find(source => {
      if (source.includes("/node_modules/") || source.startsWith("node_modules/")) return false;
      const file = sourceFile(source);
      return file !== undefined && names.some(name => readFileSync(file, "utf8").includes(name));
    });
    return [{ name: pkg.name, reasons, ...(importedFrom ? { importedFrom } : {}) }];
  });
  writeJson(stateFile(root, "selection-report.json"), {
    included: result.included.map((p) => p.name),
    excluded: result.excluded.map((p) => p.name),
    reasons: result.reasons,
    sources: map.sources,
    nativeCheck: { violations },
    expoNative,
    worklets: workletsPlan,
    appEntry,
  });
  if (violations.length) throw new Error([
    `Release native-module check failed: ${violations.length} excluded native package${violations.length === 1 ? " is" : "s are"} required.`,
    ...violations.flatMap(violation => [
      `  ${violation.name}`,
      ...violation.reasons.map(reason => `    ${reason}${reason === "used by the production bundle" && violation.importedFrom ? ` (e.g. ${violation.importedFrom})` : ""}`),
      "    excluded by desktop.config.json expo.autolinking.exclude",
    ]),
    "Fix: stop excluding it, or remove the import. In legend-apps, add the package (or its @legendapp/spark/<subpath>) to apps/<app>/app.manifest.ts nativeModules.macos.",
    "Details: .spark/selection-report.json (nativeCheck)",
  ].join("\n"));
  return { included: result.included, excluded: result.excluded, reasons: result.reasons, omitExpoModules: expoNative.omitted.length > 0 };
}

export function warnExampleBundleId(config: any) {
  const id = config.expo?.macos?.bundleIdentifier;
  if (id?.startsWith("com.example.")) console.warn(`Warning: the bundle ID is still the placeholder ${id}. Change bundleIdentifier in desktop.config.json to an ID you own before you distribute this app.`);
}

type BuildResult = WindowsBuild;

export async function build(
  root: string,
  mode: "go" | "dev" | "preview" | "release",
  force = false,
): Promise<BuildResult> {
  return withBuildLock(root, async () => {
    const result = await buildUnlocked(root, mode, force);
    if (mode === "go") {
      registerRuntime(result.app);
      console.log("Spark Runner registered. Apps will discover it automatically.");
    }
    return result;
  });
}

export async function prebuild(root: string): Promise<void> {
  if (projectPlatform(root) !== "macos") throw new Error("macOS preparation requires --platform macos.");
  await withBuildLock(root, async () => {
    prepareConfig(root);
    prepareMacOSDependencies(root);
    await doctor(root, { nativeBuild: false });
    const chosen = { included: nativePackages(root), excluded: [] as NativePackage[] };
    validateBuildModules("dev", chosen.included);
    await prepareMacOS(root, chosen, false);
    console.log("macOS native project and CocoaPods dependencies are ready.");
  });
}

async function withBuildLock<T>(root: string, action: () => Promise<T>): Promise<T> {
  await ensurePatchRegistry(root);
  assertNativePatchPreflight(root);
  const lock = stateFile(root, "build.lock");
  mkdirSync(path.dirname(lock), { recursive: true });
  try {
    const fd = openSync(lock, "wx");
    writeFileSync(fd, String(process.pid));
    closeSync(fd);
  } catch (error: any) {
    if (error.code !== "EEXIST") throw error;
    const pid = Number(readFileSync(lock, "utf8"));
    if (!Number.isInteger(pid) || pid <= 0)
      throw new Error(`Invalid build lock: ${lock}. Check for an active build or prebuild before removing it.`);
    try {
      process.kill(pid, 0);
    } catch (signalError: any) {
      if (signalError.code === "ESRCH") {
        rmSync(lock);
        return withBuildLock(root, action);
      }
    }
    throw new Error(`Another build or prebuild owns this project (PID ${pid}). Wait for it to finish.`);
  }
  try {
    return await action();
  } finally {
    rmSync(lock, { force: true });
  }
}

async function buildUnlocked(
  root: string,
  mode: "go" | "dev" | "preview" | "release",
  force: boolean,
): Promise<BuildResult> {
  if (projectPlatform(root) === "windows") return buildWindows(root, mode, force, () => analyze(root));
  prepareConfig(root);
  if (mode === "release") warnExampleBundleId(readAppConfig(root));
  if (mode === "go") {
    const issues = goConfigurationIssues(readAppConfig(root));
    if (issues.length) throw new Error(`Build the Spark Runner from a generic SDK starter: ${issues.join("; ")}`);
  }
  await doctor(root);
  const productionGraph = mode === "release" || mode === "preview";
  const chosen = productionGraph
    ? await analyze(root, mode)
    : { included: nativePackages(root), excluded: [] as NativePackage[] };
  validateBuildModules(mode, chosen.included);
  prepareMacOSDependencies(root);
  const runtime = runtimeFor(root, chosen.included, mode);
  const productionHash = productionGraph
    ? hashFiles(root, [path.relative(root, stateFile(root, "analysis/app.js"))])
    : undefined;
  if (productionHash)
    runtime.fingerprint = digest(runtime.fingerprint + productionHash);
  const resultFile = stateFile(root, `${mode}-build.json`);
  const { preparation, nativeConfig, nativeRoot, workspace } = await prepareMacOS(root, chosen, force);
  const name = workspace.slice(0, -".xcworkspace".length);
  // Finder and the Dock show the bundle's file name; the executable keeps Xcode's name.
  const displayName = nativeConfig.name || name;
  const product = `${displayName.includes("/") || displayName.includes("\0") ? name : displayName}.app`;
  const target = stateFile(root, `products/macos-${runtime.arch}/${mode}`);
  const destination = path.join(target, product);
  const existing = existsSync(resultFile) ? readJson(resultFile) : undefined;
  const publishedRuntime = existing && readRuntime(existing.app);
  if (!force && existing &&
    existing.runtime.fingerprint === runtime.fingerprint &&
    existing.preparation?.fingerprint === preparation.fingerprint &&
    existing.app === destination &&
    publishedRuntime?.fingerprint === runtime.fingerprint &&
    (mode !== "release" || releaseArtifactsMatch(existing))
  ) {
    console.log(`Reusing ${existing.app}`);
    return existing;
  }
  const reasons = force ? ["forced build"] : !existing ? ["no cached app"] : [
    ...preparationChanges(existing.preparation, preparation),
    ...(existing.runtime.fingerprint !== runtime.fingerprint ? ["runtime inputs changed"] : []),
    ...(publishedRuntime?.fingerprint !== existing.runtime.fingerprint ? ["published app does not match its receipt"] : []),
    ...(existing.app !== destination ? [`cached app is not ${product}`] : []),
  ];
  if (reasons.length === 0) reasons.push("cached app or source map does not match its receipt");
  console.log(`Building ${mode} runtime: ${reasons.join("; ")}.`);
  const configuration = mode === "release" ? "Release" : "Debug";
  const xcodeArch = macOSXcodeArchitecture(runtime.arch);
  const derived = stateFile(root, `DerivedData/macos-${runtime.arch}`);
  // With a source map, hermesc keeps line info in the map instead of the app's bytecode.
  const sourceMap = path.join(derived, releaseMapName);
  rmSync(sourceMap, { force: true });
  if (mode === "release") {
    const intermediates = path.join(derived, "Build/Intermediates.noindex");
    mkdirSync(intermediates, { recursive: true });
    writeFileSync(path.join(intermediates, "spark-exports.txt"), "_SparkStorageNamespace\n");
  }
  await run(
    root,
    [
      "xcodebuild",
      "-workspace",
      path.join(nativeRoot, workspace),
      "-scheme",
      `${name}-macOS`,
      "-configuration",
      configuration,
      "-destination",
      `platform=macOS,arch=${xcodeArch}`,
      "-derivedDataPath",
      derived,
      `ARCHS=${xcodeArch}`,
      "ONLY_ACTIVE_ARCH=YES",
      "CODE_SIGNING_ALLOWED=NO",
      ...(mode === "release" ? macOSReleaseSettings : []),
      ...macOSSourcePathSettings(root, mode),
      "-jobs",
      /^\d+$/.test(process.env.SPARK_XCODEBUILD_JOBS ?? "") ? process.env.SPARK_XCODEBUILD_JOBS! : "8",
      "build",
    ],
    {
      // Absolute, like analysis: Metro resolves a relative entry from its server root.
      env: { RCT_NEW_ARCH_ENABLED: "1", ENTRY_FILE: path.resolve(root, entryFile(root)), ...(mode === "release" ? { SOURCEMAP_FILE: sourceMap } : {}), ...(productionGraph ? { SPARK_RUNTIME_SOURCES: stateFile(root, "analysis/runtime-sources.json") } : {}) },
      label: `Building ${mode === "go" ? "Spark Runner" : mode} runtime (${configuration}, ${runtime.arch})`,
    },
  );
  const products = path.join(derived, "Build", "Products", configuration);
  // The scheme's product, not the first .app: a renamed app leaves its old bundle in DerivedData.
  const built = path.join(products, `${name}.app`);
  if (!existsSync(built)) throw new Error(`Build completed without ${name}.app.`);
  const result: BuildResult & { product: string; preparation: NativePreparation } = {
    app: destination,
    // Older receipts may record a stale bundle selected from DerivedData.
    product,
    runtime: runtimeFor(root, chosen.included, mode),
    preparation,
  };
  if (mode === "go" && process.env.SPARK_RELEASE_REVISION) {
    if (!/^[a-f0-9]{40}$/.test(process.env.SPARK_RELEASE_REVISION)) throw new Error("Invalid release source revision");
    result.runtime.sourceRevision = process.env.SPARK_RELEASE_REVISION;
  }
  if (productionHash)
    result.runtime.fingerprint = digest(
      result.runtime.fingerprint + productionHash,
    );
  const staging = `${target}.staging`;
  const stagedApp = path.join(staging, product);
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(staging, { recursive: true });
  try {
    cpSync(built, stagedApp, { recursive: true, verbatimSymlinks: true });
    const map = mode === "release" ? readMap(sourceMap) : undefined;
    if (mode === "release") {
      if (!existsSync(path.join(stagedApp, "Contents/Resources/main.jsbundle"))) throw new Error("Standalone build is missing its JavaScript bundle.");
      if (!map) throw new Error("Standalone build is missing its JavaScript source map.");
      writeFileSync(path.join(staging, releaseMapName), map, { mode: 0o600 });
      checkReleaseTestDriver(stagedApp, nativeConfig.macos?.testDriverInRelease === true);
      const plist = path.join(stagedApp, "Contents/Info.plist");
      const info = JSON.parse(await run(root, ["plutil", "-convert", "json", "-o", "-", plist], { capture: true }));
      const ats = info.NSAppTransportSecurity;
      if (ats && "NSAllowsLocalNetworking" in ats) {
        const key = Object.keys(ats).length === 1
          ? "NSAppTransportSecurity" : "NSAppTransportSecurity.NSAllowsLocalNetworking";
        await run(root, ["plutil", "-remove", key, plist], { capture: true });
      }
    }
    // prebuild can update package/config fields; cache the actual post-generation inputs.
    writeJson(
      path.join(stagedApp, "Contents/Resources/spark-runtime.json"),
      result.runtime,
    );
    if (mode === "release") await prepareCustomizeArtifacts(root, result.runtime, stagedApp);
    copyHelpers(root, stagedApp, readAppConfig(root).expo?.extra?.spark?.helpers);
    if (mode === "release") {
      // Hermes is prebuilt, so Xcode's app/Pod compiler settings cannot strip it.
      // Current pods ship hermesvm.framework; older builds named it hermes.framework.
      for (const name of ["hermesvm", "hermes"]) {
        const hermes = path.join(stagedApp, `Contents/Frameworks/${name}.framework/Versions/Current/${name}`);
        if (existsSync(hermes))
          await run(root, ["strip", "-S", "-x", hermes], { capture: true });
      }
    }
    // Development apps can opt into a local identity for same-team native plugins.
    // Standalone outputs remain ad-hoc until `spark package` signs its staging copy.
    await run(
      root,
      ["codesign", "--force", "--deep", "--sign", localSigningIdentity(root, mode), stagedApp],
      { capture: true },
    );
    if (map) result.releaseArtifacts = { appHash: artifactHash(stagedApp), mapHash: byteHash(map) };
    publishDirectory(staging, target, stateFile(root, "tools"));
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
  writeJson(resultFile, result);
  console.log(`Built ${destination}`);
  return result;
}

async function prepareMacOS(root: string, chosen: { included: NativePackage[]; excluded: NativePackage[]; omitExpoModules?: boolean }, force: boolean) {
  // RNW's CLI config probes for PowerShell when Expo autolinking loads it on macOS.
  const excludedNames = [...new Set<string>([
    "react-native-windows",
    ...(readAppConfig(root).expo.autolinking?.exclude ?? []),
    ...chosen.excluded.map((p) => p.name),
  ])];
  // Only the macOS Podfile drops these; iOS and Android builds reading the shared config keep them.
  const withoutMacOSPod = chosen.included.filter(lacksMacOSPod).map((p) => p.name).filter((name) => !excludedNames.includes(name));
  const search = desktopSearchPath(root, "macos");
  writeJson(stateFile(root, "native-selection.json"), {
    excluded: [...excludedNames, ...withoutMacOSPod],
    withoutMacOSPod,
    omitExpoModules: chosen.omitExpoModules === true,
    included: chosen.included.map(p => ({ name: p.name, root: autolinkingRoot(search, p) })),
  });
  const rnConfig = path.join(root, "react-native.config.js");
  const marker = "// Generated by spark; extend with configuration plugins.";
  if (!isUniversal(root) && (
    existsSync(rnConfig) &&
    !readFileSync(rnConfig, "utf8").startsWith(marker) &&
    !(isExpoProject(root) && readFileSync(rnConfig, "utf8").includes("// spark: existing Expo project"))
  ))
    throw new Error(
      "Existing react-native.config.js is not spark-managed. Compose the native selection explicitly before building.",
    );
  if (!isUniversal(root)) writeFileSync(
    rnConfig,
    `${marker}\nconst selection = require('./.spark/native-selection.json');\nmodule.exports = { dependencies: Object.fromEntries([\n...selection.included.map(p => [p.name, { root: p.root }]),\n...selection.excluded.map(name => [name, { platforms: selection.withoutMacOSPod.includes(name) ? { macos: null } : { ios: null, macos: null, android: null } }])\n]) };\n`,
  );
  const pkg = readJson(path.join(root, "package.json"));
  if (!isUniversal(root)) {
    pkg.expo ??= {};
    pkg.expo.autolinking ??= {};
    pkg.expo.autolinking.exclude = excludedNames;
    writeJson(path.join(root, "package.json"), pkg);
  }
  const currentPreparation = () => {
    const inputs = nativePreparationInputs(root, chosen.included);
    return { fingerprint: digest(JSON.stringify(inputs)), inputs, projectFingerprint: nativeProjectFingerprint(inputs, chosen.included) };
  };
  let preparation = currentPreparation();
  const preparedFile = stateFile(root, "native-preparation.json");
  const prepared: NativePreparation | undefined = existsSync(preparedFile) ? readJson(preparedFile) : undefined;
  const nativeRoot = path.join(root, "macos");
  const hasNativeProject = existsSync(nativeRoot) && readdirSync(nativeRoot).some(name =>
    name.endsWith(".xcodeproj") && existsSync(path.join(nativeRoot, name, "project.pbxproj")));
  const needsProject = force || !hasNativeProject || prepared?.projectFingerprint !== preparation.projectFingerprint;
  const needsPreparation =
    needsProject ||
    prepared?.fingerprint !== preparation.fingerprint ||
    !existsSync(path.join(nativeRoot, "Podfile.lock")) ||
    !existsSync(path.join(nativeRoot, "Pods/Manifest.lock")) ||
    readFileSync(path.join(nativeRoot, "Podfile.lock"), "utf8") !== readFileSync(path.join(nativeRoot, "Pods/Manifest.lock"), "utf8");
  const nativeConfig = readAppConfig(root).expo;
  const missing = needsProject ? [] : missingNativeFrameworks(root);
  if (needsPreparation || missing.length) rmSync(preparedFile, { force: true });
  if (needsProject) {
    const template = path.join(import.meta.dirname, "expo-desktop-template-bare-minimum-55.83.10.tgz");
    if (!existsSync(template)) throw new Error("Spark's bundled macOS prebuild template is missing. Reinstall Spark and retry.");
    console.log(`Preparing native project (preserving CocoaPods cache): ${force ? "forced build" : !hasNativeProject ? "native project missing" : preparationChanges(prepared, preparation).join("; ") || "native project provenance missing"}.`);
    const manifest = readFileSync(path.join(root, "package.json"), "utf8");
    const appJson = path.join(root, "app.json");
    const originalAppJson = existsSync(appJson) ? readFileSync(appJson, "utf8") : undefined;
    try {
      await preserveMacOSPods(root, () => run(
        root,
        [
          binary(root, "expo-desktop"),
          "prebuild",
          "--platform",
          "macos",
          "--template",
          template,
          "--no-install",
          // Template renaming is not idempotent (HelloWorld becomes
          // LegendHelloWorld, then LegendLegendHelloWorld). Native projects
          // are generated output; recreate them only when project inputs change.
          "--clean",
        ],
        { env: { CI: "1" }, label: "Generating native project" },
      ));
      // Expo Desktop copies all-platform template dependencies even for macOS. Preserve this
      // platform's installed manifest instead of silently adding uninstalled Windows packages.
    } finally {
      writeFileSync(path.join(root, "package.json"), manifest);
      // Upstream template replacement also rewrites app.json substrings.
      if (originalAppJson !== undefined) writeFileSync(appJson, originalAppJson);
    }
  }
  if (needsPreparation) {
    // ReactCodegen's source glob must not pick up bindings from a previously larger graph.
    rmSync(path.join(root, "macos/build/generated"), {
      recursive: true,
      force: true,
    });
  }
  if (needsPreparation || missing.length) {
    if (needsPreparation && !needsProject) console.log(`Updating CocoaPods dependencies: ${prepared?.fingerprint !== preparation.fingerprint ? preparationChanges(prepared, preparation).join("; ") : "CocoaPods state missing or stale"}.`);
    if (missing.length && !needsPreparation) console.log(`Restoring missing native frameworks:\n${missing.join("\n")}`);
    await run(root, ["pod", "install"], {
      cwd: path.join(root, "macos"),
      env: { RCT_NEW_ARCH_ENABLED: "1" },
      label: "Installing CocoaPods dependencies",
    });
    // pod install can unpack the debug Hermes VM. An empty marker makes React Native's build phase
    // extract the VM for whichever configuration builds next.
    writeFileSync(path.join(root, "macos/Pods/.last_build_configuration"), "");
    const remaining = missingNativeFrameworks(root);
    if (remaining.length) throw new Error(`Native frameworks are missing after pod install. Restore the package's native artifacts and retry:\n${remaining.join("\n")}`);
  }
  await restoreNativeMetadata(root, nativeConfig);
  const workspace = readdirSync(nativeRoot).find((name) =>
    name.endsWith(".xcworkspace"),
  );
  if (!workspace)
    throw new Error("Prebuild did not produce a macOS workspace.");
  if (needsPreparation || missing.length) {
    preparation = currentPreparation();
    writeJson(preparedFile, preparation);
  }
  return { preparation, nativeConfig, nativeRoot, workspace };
}
