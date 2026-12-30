import { patchDownload } from "./fixtures/patch-download.ts";
import { sdkPins } from "../packages/cli/src/release.ts";
import { VERSION } from "../packages/cli/src/project.ts";
import { spawnProcess, which } from "../packages/cli/src/process.ts";
import { packSpark } from "../scripts/pack-spark.ts";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const framework = path.resolve(import.meta.dirname, "..");
const root = mkdtempSync(path.join(os.tmpdir(), "spark-packed-consumer-"));
async function runNpm(consumer: string, args: string[]) {
  return runManager("npm", consumer, args);
}
async function runManager(manager: string, consumer: string, args: string[]) {
  const child = spawnProcess([manager, ...args], { cwd: consumer, env: { ...process.env, CI: "1" }, stdout: "pipe", stderr: "pipe" });
  const [status, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout!).text(), new Response(child.stderr!).text()]);
  return { status, output: `${stdout}\n${stderr}` };
}
async function managerVersion(manager: string) {
  try { return await runManager(manager, root, ["--version"]); }
  catch (error) { return { status: 127, output: String(error) }; }
}
function managerInstallArgs(manager: string): string[] {
  switch (manager) {
    case "npm": return ["install", "--ignore-scripts", "--no-audit", "--no-fund"];
    case "pnpm": return ["install", "--ignore-scripts", "--no-frozen-lockfile", "--reporter=append-only"];
    case "yarn": return ["install", "--ignore-scripts", "--non-interactive", "--no-progress", "--no-default-rc", "--registry", "https://registry.npmjs.org"];
    case "bun": return ["install", "--ignore-scripts"];
    default: throw new Error(`Unsupported consumer package manager: ${manager}`);
  }
}
async function verifyConsumerSingletons(consumer: string) {
  const require = createRequire(path.join(consumer, "package.json"));
  const pkg = require("@legendapp/spark/package.json");
  const expected = new Map([
    ["react", realpathSync(require.resolve("react/package.json"))],
    ["react-native", realpathSync(require.resolve("react-native/package.json"))],
    ["expo", realpathSync(require.resolve("expo/package.json"))],
  ]);
  const vendor = path.join(consumer, "node_modules/@legendapp/spark/vendor/node_modules");
  for (const name of pkg.spark.bundledModules as string[]) {
    const internal = path.join(vendor, name, "package.json");
    if (!existsSync(internal)) throw new Error(`Packed internal package is missing: ${path.relative(consumer, internal)}`);
    const internalRequire = createRequire(realpathSync(internal));
    const internalManifest = JSON.parse(readFileSync(internal, "utf8"));
    for (const peer of expected.keys()) {
      if (!internalManifest.peerDependencies?.[peer] && !internalManifest.dependencies?.[peer]) continue;
      let resolved: string;
      try { resolved = realpathSync(internalRequire.resolve(`${peer}/package.json`)); }
      catch { throw new Error(`${internalManifest.name} declares ${peer} but could not resolve the consumer installation`); }
      if (resolved !== expected.get(peer)) throw new Error(`${internalManifest.name} resolved a duplicate ${peer}: ${resolved}`);
    }
  }
  return Object.fromEntries(expected);
}
function verifyCliToolchain(consumer: string) {
  const require = createRequire(path.join(consumer, "package.json"));
  const sdk = require("@legendapp/spark/package.json");
  const cliManifestPath = path.join(consumer, "node_modules/@legendapp/spark/vendor/node_modules/@legendapp/spark-cli/package.json");
  const cli = JSON.parse(readFileSync(cliManifestPath, "utf8"));
  if (cli.dependencies.npm !== "11.21.1" || cli.dependencies.ws !== "8.21.0") throw new Error("Packed CLI dependency pins do not include the verified npm and WebSocket fixes");
  const cliRequire = createRequire(realpathSync(cliManifestPath));
  const npmPath = cliRequire.resolve("npm/package.json");
  const npm = JSON.parse(readFileSync(npmPath, "utf8"));
  const tarPath = path.join(path.dirname(npmPath), "node_modules/tar/package.json");
  const tar = JSON.parse(readFileSync(tarPath, "utf8"));
  const wsPath = cliRequire.resolve("ws/package.json");
  const ws = JSON.parse(readFileSync(wsPath, "utf8"));
  if (npm.version !== "11.21.1" || npm.dependencies.tar !== "^7.5.22" || tar.version !== "7.5.22") throw new Error(`Packed CLI resolved npm ${npm.version} with bundled tar ${tar.version}; expected npm 11.21.1 with tar 7.5.22`);
  if (ws.version !== "8.21.0") throw new Error(`Packed CLI resolved ws ${ws.version}; expected 8.21.0`);
  if (sdk.dependencies.npm !== "11.21.1" || sdk.dependencies.ws !== "8.21.0") throw new Error("Packed SDK public dependency manifest does not expose the verified CLI tool versions");
  return { npm: npm.version, tar: tar.version, ws: ws.version };
}
async function verifyCliRuntimes(consumer: string) {
  const cli = path.join(consumer, "node_modules/@legendapp/spark/bin/spark.cjs");
  for (const runtime of ["node", "bun"]) {
    const executable = which(runtime);
    if (!executable) throw new Error(`Install ${runtime} to verify the packed CLI runtime matrix`);
    const child = spawnProcess([executable, cli, "--help"], { cwd: consumer, stdout: "pipe", stderr: "pipe" });
    const [status, out, err] = await Promise.all([child.exited, new Response(child.stdout!).text(), new Response(child.stderr!).text()]);
    if (status !== 0 || !out.includes("--package-manager npm|pnpm|yarn|bun")) throw new Error(`Packed CLI failed on ${runtime}:\n${out}\n${err}`);
  }
}
function manifest(archive: string, react: string) {
  return {
    name: "spark-packed-consumer",
    version: "1.0.0",
    private: true,
    dependencies: {
      "@legendapp/spark": `file:${archive}`,
      expo: "55.0.32",
      react,
      ...(react === "19.2.0" ? { "react-dom": react } : {}),
      "react-native": "0.83.10",
    },
    devDependencies: { "@types/node": "24.13.6", "@types/react": "19.2.18", typescript: "5.9.3" },
  };
}
try {
  const artifacts = path.join(root, "artifacts"); mkdirSync(artifacts);
  const release = { schema: 1 as const, version: VERSION, revision: "a".repeat(40), packages: {}, runners: {} };
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== "--archive")) throw new Error("Usage: bun tests/packed-consumer.integration.ts [--archive /path/to/release.tgz]");
  const archive = args.length ? path.resolve(args[1]!) : path.join(artifacts, await packSpark(framework, artifacts, release));
  const archiveName = path.basename(archive);
  const archiveHash = createHash("sha256").update(readFileSync(archive)).digest("hex");
  const consumer = path.join(root, "consumer"); mkdirSync(consumer);
  // Since #524 enriched-html is an app-owned optional backend; install it to exercise web pin repair.
  const consumerManifest = manifest(archive, "19.2.0");
  const pins = sdkPins();
  writeFileSync(path.join(consumer, "package.json"), JSON.stringify({ ...consumerManifest, overrides: { ...pins, "expo-asset": "55.0.20" }, dependencies: { ...consumerManifest.dependencies, ...pins, "expo-audio": "55.0.18", "react-native-enriched-html": "1.1.1" } }, null, 2) + "\n");
  const install = await runNpm(consumer, managerInstallArgs("npm"));
  if (install.status !== 0) throw new Error(`Compatible packed consumer install failed (${install.status}):\n${install.output}`);

  const require = createRequire(path.join(consumer, "package.json"));
  const pkg = require("@legendapp/spark/package.json");
  if (pkg.version !== VERSION || pkg.peerDependencies.react !== "^19.2.0" || pkg.peerDependencies["react-native"] !== "0.83.10") throw new Error("Installed packed Spark peer baseline differs from the release manifest");
  if (pkg.peerDependencies["react-dom"] !== "^19.2.0" || pkg.peerDependenciesMeta?.["react-dom"]?.optional !== true) throw new Error("React DOM must remain an optional public peer");
  if (pkg.packageManager) throw new Error("The published SDK must not impose the repository package manager on consumers");
  await verifyCliRuntimes(consumer);
  const cliToolchain = verifyCliToolchain(consumer);
  const singletonPaths = await verifyConsumerSingletons(consumer);
  const publicReact = singletonPaths.react!;
  const graph = await runNpm(consumer, ["ls", "react", "react-dom", "react-native", "expo", "--all", "--json"]);
  if (graph.status !== 0) throw new Error(`Installed framework dependency graph is invalid:\n${graph.output}`);
  const graphJson = JSON.parse(graph.output.slice(graph.output.indexOf("{")));
  const versions = new Map<string, Set<string>>();
  const visit = (node: any) => {
    for (const name of ["react", "react-native", "expo"]) {
      const dependency = node.dependencies?.[name];
      if (dependency?.version) (versions.get(name) ?? versions.set(name, new Set()).get(name)!).add(dependency.version);
    }
    for (const dependency of Object.values(node.dependencies ?? {}) as any[]) visit(dependency);
  };
  visit(graphJson);
  for (const name of ["react", "react-native", "expo"]) if (versions.get(name)?.size !== 1) throw new Error(`Installed graph contains multiple or missing ${name} versions: ${[...(versions.get(name) ?? [])].join(", ")}`);

  if (require("@legendapp/spark/config").readConfig === undefined || require("@legendapp/spark/metro").withDesktop === undefined) throw new Error("Installed package entry points did not resolve");
  const types = require("typescript");
  const typeFixture = path.join(consumer, "consumer-types.tsx");
  writeFileSync(typeFixture, readFileSync(path.join(framework, "tests/public-feature-types.types.ts"), "utf8"));
  const program = types.createProgram([typeFixture], {
    strict: true, noEmit: true, skipLibCheck: true, allowImportingTsExtensions: true, target: types.ScriptTarget.ES2022,
    module: types.ModuleKind.ESNext, moduleResolution: types.ModuleResolutionKind.Bundler,
    types: ["node", "react"], jsx: types.JsxEmit.ReactJSX,
  });
  const diagnostics = types.getPreEmitDiagnostics(program).map((diagnostic: any) => types.flattenDiagnosticMessageText(diagnostic.messageText, "\n"));
  if (diagnostics.length) throw new Error(`Installed consumer declarations failed to typecheck:\n${diagnostics.join("\n")}`);

  writeFileSync(path.join(consumer, "app.json"), JSON.stringify({ expo: { name: "preflight-fixture", slug: "preflight-fixture", platforms: ["macos"] } }, null, 2) + "\n");
  // Fresh and upgraded apps record their installed version before native preflight.
  mkdirSync(path.join(consumer, ".spark"));
  writeFileSync(path.join(consumer, ".spark/version"), VERSION + "\n");
  const registry = require("./node_modules/@legendapp/spark/vendor/node_modules/@legendapp/spark-desktop-config/patch-registry.cjs");
  await registry.ensurePatchRegistry(consumer, { fetcher: patchDownload(framework), cache: path.join(root, "registry"), tty: false });
  const webPins = await runNpm(consumer, ["exec", "--", "spark", "build", "--dev"]);
  if (webPins.status === 0 || !webPins.output.includes("Run npm install")) throw new Error(`Installed CLI did not repair outdated enriched-html web pins:\n${webPins.output}`);
  const reinstall = await runNpm(consumer, managerInstallArgs("npm"));
  if (reinstall.status !== 0) throw new Error(`Web pin reinstall failed:\n${reinstall.output}`);
  // With lifecycle scripts disabled, native preparation must repair a plain registry install.
  const cliRoot = path.join(consumer, "node_modules/@legendapp/spark/vendor/node_modules/@legendapp/spark-cli/dist");
  const { assertNativePatchPreflight } = await import(path.join(cliRoot, "native-patch-preflight.js"));
  const { installedRelease, packageSources } = await import(path.join(cliRoot, "release.js"));
  const sources = packageSources(undefined, installedRelease());
  for (const [name, version] of Object.entries(pins)) {
    if (sources[name] !== version) throw new Error(`Upgrade would not replace the archive for ${name}`);
  }
  assertNativePatchPreflight(consumer);
  assertNativePatchPreflight(consumer);
  const desktop = path.join(consumer, ".spark", process.platform === "win32" ? "windows" : "macos", "node_modules");
  for (const name of Object.keys(pins)) {
    if (existsSync(path.join(consumer, "node_modules", name, ".spark-base.patch"))) throw new Error(`Spark edited shared ${name}`);
    const installed = JSON.parse(readFileSync(path.join(desktop, name, "package.json"), "utf8"));
    if (!installed.spark?.workspacePatch?.patchHash || installed.spark.workspacePatch.patchHash !== pkg.spark.nativePatchRequirements.packages[name].patchHash)
      throw new Error(`Missing SDK patch receipt for ${name}`);
  }
  const appFile = path.join(consumer, "package.json");
  const app = JSON.parse(readFileSync(appFile, "utf8"));
  writeFileSync(appFile, JSON.stringify({ ...app, spark: { patches: { "react-native-webview": false } } }));
  assertNativePatchPreflight(consumer);
  const webview = path.join(desktop, "react-native-webview");
  if (existsSync(path.join(webview, ".spark-base.patch")) || JSON.parse(readFileSync(path.join(webview, "package.json"), "utf8")).spark?.workspacePatch)
    throw new Error("Disabling WebView did not undo its SDK patch");
  writeFileSync(appFile, JSON.stringify(app));
  assertNativePatchPreflight(consumer);
  const audio = path.join(consumer, "node_modules/expo-audio");
  if (existsSync(path.join(audio, ".spark-base.patch")) || JSON.parse(readFileSync(path.join(audio, "package.json"), "utf8")).spark)
    throw new Error("Spark modified Expo Audio");
  if (existsSync(path.join(consumer, "spark-packages"))) throw new Error("Unexpected vendored dependency archives");

  const incompatible = path.join(root, "incompatible"); mkdirSync(incompatible);
  writeFileSync(path.join(incompatible, "package.json"), JSON.stringify(manifest(archive, "18.2.0"), null, 2) + "\n");
  const conflict = await runNpm(incompatible, ["install", "--package-lock-only", "--ignore-scripts", "--no-audit", "--no-fund"]);
  if (conflict.status === 0 || !/ERESOLVE|unable to resolve dependency tree/i.test(conflict.output)) throw new Error(`Incompatible React baseline was not rejected by npm peer resolution:\n${conflict.output}`);

  const managerResults: Array<{ manager: string; version: string; singletonVerified: boolean }> = [
    { manager: "npm", version: (await managerVersion("npm")).output.trim(), singletonVerified: true },
  ];
  rmSync(consumer, { recursive: true, force: true });
  rmSync(incompatible, { recursive: true, force: true });
  for (const manager of ["pnpm", "yarn", "bun"]) {
    const version = await managerVersion(manager);
    if (version.status !== 0) {
      managerResults.push({ manager: `${manager} (unavailable)`, version: "not installed", singletonVerified: false });
      continue;
    }
    const directory = path.join(root, `${manager}-consumer`); mkdirSync(directory);
    try {
      writeFileSync(path.join(directory, "package.json"), JSON.stringify(manifest(archive, "19.2.0"), null, 2) + "\n");
      console.log(`Installing packed SDK with ${manager}@${version.output.trim()} (lifecycle scripts disabled).`);
      const managerInstall = await runManager(manager, directory, managerInstallArgs(manager));
      if (managerInstall.status !== 0) throw new Error(`${manager}@${version.output.trim()} failed to install the packed SDK graph:\n${managerInstall.output}`);
      const resolved = await verifyConsumerSingletons(directory);
      verifyCliToolchain(directory);
      await verifyCliRuntimes(directory);
      const managerRequire = createRequire(path.join(directory, "package.json"));
      const sdkFile = managerRequire.resolve("@legendapp/spark/package.json");
      const sdkRequire = createRequire(sdkFile);
      const { prepareNativePatches } = sdkRequire("./vendor/node_modules/@legendapp/spark-desktop-config/native-patches.cjs");
      await sdkRequire("./vendor/node_modules/@legendapp/spark-desktop-config/patch-registry.cjs")
        .ensurePatchRegistry(directory, { fetcher: patchDownload(framework), cache: path.join(root, "registry"), tty: false });
      prepareNativePatches(directory);
      const copies = prepareNativePatches(directory);
      const runtimes = path.join(copies["@react-native-runtimes/core"].root, "package.json");
      if (!JSON.parse(readFileSync(runtimes, "utf8")).spark?.workspacePatch) throw new Error(`${manager} missed Runtimes patch`);
      createRequire(runtimes)("./metro.js");
      if (managerRequire("@legendapp/spark/config").readConfig === undefined || managerRequire("@legendapp/spark/metro").withDesktop === undefined) throw new Error(`${manager} packed config/Metro exports did not resolve`);
      if (new Set(Object.values(resolved)).size !== 3) throw new Error(`${manager} did not resolve one consumer path each for React, React Native, and Expo`);
      managerResults.push({ manager, version: version.output.trim(), singletonVerified: true });
      console.log(`PASS: ${manager} installed and resolved package exports with one React/RN/Expo path; its temporary consumer will be removed.`);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }

  console.log(`PASS: full ${VERSION} Spark archive ${archiveName} (sha256 ${archiveHash}) installed with ${managerResults.map(result => `${result.manager}@${result.version}${result.singletonVerified ? " (single React/RN/Expo paths)" : " (not tested)"}`).join(", ")}; packed CLI ran on Node and Bun for all installed managers and resolved npm ${cliToolchain.npm} with tar ${cliToolchain.tar} and ws ${cliToolchain.ws}; React DOM public peer remained optional and the fixture supplied its matching web renderer; complete public declarations typechecked with npm; npm rejected React 18.2.0 peer conflict; installed CLI applied all four SDK patches twice. Lifecycle scripts and native compilation were intentionally skipped.`);
} finally {
  rmSync(root, { recursive: true, force: true });
}
