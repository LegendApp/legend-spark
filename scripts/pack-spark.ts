import { validateRegistryFiles } from "./patch-registry.ts";
import { selectPatch, validateRegistry } from "../packages/config-plugin/patch-registry.cjs";
import { validateRelease, type ReleaseManifest } from "../packages/cli/src/release.ts";
// @ts-ignore JavaScript build utility shared with the Node launcher.
import { buildCLI } from "./build-node.mjs";
import { assertNoHomeFolder } from "./private-paths.ts";
import { spawnProcess } from "../packages/cli/src/process.ts";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import path from "node:path";
import os from "node:os";
import { bundledPatchRequirements } from "./native-patch-requirements.ts";

/** One published archive; native modules retain private identities for codegen and pruning. */
export async function packSpark(root: string, output: string, release?: ReleaseManifest) {
  buildCLI(root);
  const req = createRequire(path.join(root, "packages/cli/package.json"));
  const npm = path.join(path.dirname(req.resolve("npm/package.json")), "bin/npm-cli.js");
  const temporary = mkdtempSync(path.join(os.tmpdir(), "spark-package-"));
  const stage = path.join(temporary, "spark");
  const archives = path.join(temporary, "archives");
  mkdirSync(archives);
  mkdirSync(output, { recursive: true });
  // AppleDouble root entries break Yarn Classic's strip-one-component extractor.
  async function command(argv: string[], cwd: string) {
    const child = spawnProcess(argv, { cwd, env: { ...process.env, COPYFILE_DISABLE: "1" }, stdout: "pipe", stderr: "pipe" });
    const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    if (code) throw new Error(`${argv[0]} failed: ${stderr}\n${stdout}`);
    return stdout;
  }
  async function pack(directory: string) {
    const result = JSON.parse(await command([process.execPath, npm, "pack", "--json", "--ignore-scripts", "--cache", path.join(temporary, "npm-cache"), "--pack-destination", archives], directory));
    return path.join(archives, result[0].filename);
  }
  async function unpack(archive: string, destination: string) {
    mkdirSync(destination, { recursive: true });
    await command(["tar", "-xzf", archive, "--strip-components=1", "-C", destination], root);
  }
  try {
    if (process.platform === "darwin") {
      await command(["bash", "packages/fff/scripts/build.sh", "--if-needed"], root);
    }
    const directories = readdirSync(path.join(root, "packages")).filter(name => existsSync(path.join(root, "packages", name, "package.json"))).sort();
    const packages = directories.map(directory => ({ directory, json: JSON.parse(readFileSync(path.join(root, "packages", directory, "package.json"), "utf8")) }))
      .filter(pkg => pkg.json.private === true || pkg.json.name === "@legendapp/spark");
    const publicPackage = packages.find(pkg => pkg.json.name === "@legendapp/spark")!;
    await unpack(await pack(path.join(root, "packages", publicPackage.directory)), stage);
    mkdirSync(path.join(stage, "patches"));
    mkdirSync(path.join(stage, "patches/camera"));
    cpSync(path.join(root, "patches/camera/upstream.json"), path.join(stage, "patches/camera/upstream.json"));
    cpSync(path.join(root, "patches/dependencies.json"), path.join(stage, "patches/dependencies.json"));
    const registry = validateRegistry(JSON.parse(readFileSync(path.join(root, "patches/registry.json"), "utf8")));
    validateRegistryFiles(root, registry);
    cpSync(path.join(root, "patches/registry.json"), path.join(stage, "patches/registry.json"));
    const macosVersion = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).overrides["react-native-macos"];
    const optionalFixes = [];
    for (const file of readdirSync(path.join(root, "patches/fixes"))) {
      const match = /^(.+)@([^@]+)\.patch$/.exec(file);
      if (!match) continue;
      const src = path.join(root, "patches/fixes", file);
      if (file === `react-native-macos@${macosVersion}.patch`) cpSync(src, path.join(stage, "patches/fixes", file));
      else optionalFixes.push({ name: match[1]!.replace("+", "/"), version: match[2],
        patch: `fixes/${file}`, sha256: createHash("sha256").update(readFileSync(src)).digest("hex") });
    }
    writeFileSync(path.join(stage, "patches/fixes.json"), JSON.stringify(optionalFixes));
    const manifest = JSON.parse(readFileSync(path.join(stage, "package.json"), "utf8"));
    const requirements = bundledPatchRequirements(root, manifest.version);
    manifest.spark = { ...manifest.spark, nativePatchRequirements: requirements };
    const pins = Object.fromEntries(Object.entries(requirements.packages).map(([name, pin]) => [name, pin.version]));
    // Expo itself brings both of these modules into every starter.
    const baseline = { "@react-native-runtimes/core": pins["@react-native-runtimes/core"]!,
      "react-native-nitro-modules": pins["react-native-nitro-modules"]!, "expo-font": "55.0.8", "expo-keep-awake": "55.0.8" };
    for (const [name, version] of Object.entries(baseline)) {
      const entry = selectPatch(registry.libraries[name]!, version, manifest.version);
      const file = entry?.sdkPatch ?? entry?.patch;
      if (!file) throw new Error(`Missing baseline patch for ${name}@${version}`);
      const destination = path.join(stage, "patches", file);
      mkdirSync(path.dirname(destination), { recursive: true });
      cpSync(path.join(root, "patches", file), destination);
    }
    const bundled = packages.filter(pkg => pkg !== publicPackage);
    if (bundled.some(pkg => pkg.json.private !== true)) throw new Error("Implementation packages must be private");
    const names = new Set(packages.map(pkg => pkg.json.name));
    // Runtimes' Metro plugin needs these before its package.json patch can take effect.
    const external: Record<string, string> = { "@babel/parser": "7.28.5", "@babel/traverse": "7.28.5" };
    const peers: Record<string, string> = {};
    const requiredPeers = new Set<string>();
    for (const pkg of packages) {
      for (const [name, version] of Object.entries(pkg.json.peerDependencies ?? {}) as [string, string][]) {
        if (!names.has(name)) {
          if (peers[name] && peers[name] !== version) throw new Error(`Conflicting peer dependency ${name}`);
          peers[name] = version;
          if (!pkg.json.peerDependenciesMeta?.[name]?.optional) requiredPeers.add(name);
        }
      }
      for (const [name, version] of Object.entries(pkg.json.dependencies ?? {}) as [string, string][]) {
        if (!names.has(name)) {
          if (external[name] && external[name] !== version) throw new Error(`Conflicting dependency ${name}: ${external[name]} / ${version}`);
          external[name] = version;
        }
      }
    }
    for (const name of ["expo", "react", "react-native", "react-dom"]) {
      if (!peers[name]) throw new Error(`Spark package is missing the ${name} peer dependency`);
      if (external[name]) throw new Error(`Singleton package ${name} cannot be both a dependency and a peer dependency`);
    }
    for (const name of ["@react-native-runtimes/core", "react-native-nitro-modules"]) {
      if (!external[name]) throw new Error(`Spark package is missing required native dependency ${name}`);
    }
    for (const name of ["react-native-enriched-markdown", "react-native-enriched-html", "react-native-webview", "@op-engineering/op-sqlite"]) {
      if (external[name] || !peers[name] || requiredPeers.has(name)) throw new Error(`Spark backend ${name} must be an optional peer dependency`);
    }
    for (const pkg of bundled) {
      const destination = path.join(stage, "node_modules", pkg.json.name);
      await unpack(await pack(path.join(root, "packages", pkg.directory)), destination);
    }
    writeFileSync(path.join(stage, "node_modules/@legendapp/spark-cli/dist/sdk-pins.json"), JSON.stringify(pins, null, 2) + "\n");
    if (release) writeFileSync(path.join(stage, "node_modules/@legendapp/spark-cli/dist/release.json"), JSON.stringify(validateRelease(release), null, 2) + "\n");
    manifest.dependencies = { ...external, ...Object.fromEntries(bundled.map(pkg => [pkg.json.name, pkg.json.version])) };
    manifest.bundledDependencies = bundled.map(pkg => pkg.json.name);
    for (const name of Object.keys(external)) { delete peers[name]; requiredPeers.delete(name); }
    manifest.peerDependencies = peers;
    manifest.peerDependenciesMeta = Object.fromEntries(Object.keys(peers).filter(name => !requiredPeers.has(name)).map(name => [name, { optional: true }]));
    writeFileSync(path.join(stage, "package.json"), JSON.stringify(manifest, null, 2) + "\n");
    const archive = await pack(stage);
    // npm needs dependency edges to collect private modules. Remove standard
    // bundle metadata afterward: npm publish normalizes it back into registry
    // dependencies, which Yarn tries to fetch. Spark owns native discovery;
    // package managers see only the public SDK and third-party dependencies.
    const final = path.join(temporary, "final");
    const contents = path.join(final, "package");
    await unpack(archive, contents);
    manifest.dependencies = external;
    manifest.spark = { ...manifest.spark, bundledModules: manifest.bundledDependencies, bundledModuleRoot: "vendor" };
    delete manifest.bundledDependencies;
    delete manifest.bundleDependencies;
    // Yarn replaces top-level node_modules during linking. Keep implementation
    // modules under a vendor anchor so their normal sibling resolution survives.
    mkdirSync(path.join(contents, "vendor"));
    renameSync(path.join(contents, "node_modules"), path.join(contents, "vendor/node_modules"));
    for (const file of [...readdirSync(contents).filter(name => /\.(?:[cm]?ts|cjs)$/.test(name)), "bin/spark.cjs"]) {
      const location = path.join(contents, file);
      const source = readFileSync(location, "utf8").replace(/(["'])(@legendapp\/spark-[^"']+)\1/g, (_match, quote, specifier) => {
        const target = path.posix.relative(path.posix.dirname(file), `vendor/node_modules/${specifier}`);
        return `${quote}${target.startsWith(".") ? target : `./${target}`}${quote}`;
      });
      writeFileSync(location, source);
    }
    writeFileSync(path.join(contents, "package.json"), JSON.stringify(manifest, null, 2) + "\n");
    assertNoHomeFolder(contents);
    await command(["tar", "-czf", archive, "-C", final, "package"], root);
    const bytes = readFileSync(archive);
    const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 12);
    const file = `legendapp-spark-${manifest.version}-${hash}.tgz`;
    cpSync(archive, path.join(output, file));
    return file;
  } finally { rmSync(temporary, { recursive: true, force: true }); }
}
