const { desktopCopy, linkDependencies, entries: desktopEntries } = require("./desktop-packages.cjs");
const { SparkError, validatePackageSettings } = require("./validation.cjs");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { createRequire } = require("node:module");
const { resolveManifest: installedManifest, desktopPatchesEnabled, bundledSource, sourceFor, selectPatch, assertRegistryVersions, patchDisabled, installedRegistryPackages, readPatch, bundledPatches, libraryFixes } = require("./patch-registry.cjs");

const optionalBackends = ["react-native-enriched-markdown", "react-native-enriched-html", "react-native-webview", "@op-engineering/op-sqlite"];
const cameraPackages = ["react-native-nitro-image", "react-native-vision-camera"];

function readManifest(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

// Find a package's manifest even when its exports map hides package.json, as Node finds the package.
function resolveManifest(req, name) {
  const file = installedManifest(req, name);
  if (!file) throw Object.assign(new Error(`Cannot find module '${name}/package.json'`), { code: "MODULE_NOT_FOUND" });
  return file;
}

const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const warned = new Set();
function warnOnce(message) {
  if (!warned.has(message)) console.warn(message);
  warned.add(message);
}

// App patches by convention: patches/<name>@<version>.patch, with + for / in scoped names. patch-package's
// <name>+<version>.patch files and bun/pnpm patchedDependencies are third-party: the package manager installs them.
function appPatchEntries(root, app) {
  const patches = [];
  const add = (name, version, file, thirdParty) => {
    patches.push([name, { version, file, thirdParty, bytes: fs.readFileSync(path.join(root, file)) }]);
  };
  const listed = { ...app.pnpm?.patchedDependencies, ...app.patchedDependencies };
  for (const [key, file] of Object.entries(listed)) {
    const at = key.lastIndexOf("@");
    add(at > 0 ? key.slice(0, at) : key, at > 0 ? key.slice(at + 1) : undefined, path.normalize(file), true);
  }
  const files = new Set(Object.values(listed).map(file => path.normalize(file)));
  const directory = path.join(root, "patches");
  // Spark's own repository keeps Spark's patches there, under the same names.
  const appFolder = fs.existsSync(directory) && !fs.existsSync(path.join(directory, "dependencies.json"));
  for (const entry of appFolder ? fs.readdirSync(directory).sort() : []) {
    const file = path.join("patches", entry);
    const own = /^(.+?)@([^@]+)\.patch$/.exec(entry);
    const match = own ?? /^((?:@[^+]+\+)?[^+@]+)\+([^+]+?)(?:\.dev)?(?:\+.*)?\.patch$/.exec(entry);
    if (match && !files.has(file)) add(match[1].replace("+", "/"), match[2], file, !own);
  }
  return patches;
}

function appPatches(root, app) {
  const patches = {};
  for (const [name, own] of appPatchEntries(root, app)) {
    const error = patches[name] && `Both ${patches[name].file} and ${own.file} patch ${name}; combine them into one.`;
    // patch-package may split one library's patch in several files; that only matters where Spark layers it.
    if (error && !(own.thirdParty && patches[name].thirdParty)) throw new Error(error);
    patches[name] = { ...own, error };
  }
  return patches;
}

// The receipt rewrites package.json with two-space JSON, so patch hunks target that form without the receipt.
function withoutReceipt(text) {
  const manifest = JSON.parse(text);
  if (manifest.spark?.workspacePatch) delete manifest.spark.workspacePatch;
  if (manifest.spark?.dependencyPatch) {
    delete manifest.spark.dependencyPatch;
    // SDK diffs include their own manifest metadata. Keep it for reverse matching.
    if (!manifest.spark.upstreamIntegrity && !manifest.spark.upstreamRevision) delete manifest.spark.sdk;
    delete manifest.spark.requires;
    if (!Object.keys(manifest.spark).length) delete manifest.spark;
  }
  return JSON.stringify(manifest, null, 2) + "\n";
}

let beforePatchWrite;
function onPatchWrite(listener) { beforePatchWrite = listener; }

// Layers are [Spark's patch, the app's patch], each { text, applied, apply, error }, where applied is the
// layer's text the package may hold when it differs from text. A file may hold both layers, Spark's alone,
// the app's alone (installed by a package manager) or neither: undo what it holds, then apply the enabled
// layers. Every file is verified before any is written.
function layerPatches(packageRoot, name, layers, { dryRun = false } = {}) {
  const { parsePatch, applyPatch, reversePatch } = require("diff");
  const files = new Map();
  const add = (text, index, kind) => {
    for (const patch of text ? parsePatch(text) : []) {
      let relative = patch.newFileName.replace(/^b\//, "");
      if (relative.startsWith(`node_modules/${name}/`)) relative = relative.slice(`node_modules/${name}/`.length);
      const target = path.resolve(packageRoot, relative);
      if (!target.startsWith(packageRoot + path.sep) || patch.newFileName === "/dev/null") throw new Error(`Invalid native patch target: ${relative}`);
      // A package may contain directory links into the shared installation.
      for (let dir = path.dirname(target); dir !== packageRoot; dir = path.dirname(dir)) {
        if (fs.lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`Invalid native patch target: ${relative}`);
      }
      if (!files.has(relative)) files.set(relative, { target, held: [], patches: [] });
      (files.get(relative)[kind][index] ??= []).push(patch);
    }
  };
  layers.forEach((layer, index) => {
    add(layer?.applied ?? layer?.text, index, "held");
    if (layer?.apply) add(layer.text, index, "patches");
  });
  const created = patch => patch?.oldFileName === "/dev/null";
  // A layer may patch a file twice, as Spark's patch with fixes does.
  const undo = (text, patches = []) => patches.reduceRight((text, patch) => {
    if (text === false) return text;
    const result = applyPatch(text, reversePatch(patch));
    return created(patch) && result !== "" ? false : result;
  }, text);
  const writes = [];
  for (const [relative, { target, held, patches }] of files) {
    let current = fs.existsSync(target) ? fs.readFileSync(target, "utf8") : "";
    if (relative === "package.json") current = withoutReceipt(current);
    let next = [[0, 1], [0], [1]].map(state => state.reduceRight((text, index) => undo(text, held[index]), current))
      .find(text => text !== false) ?? current;
    layers.forEach((layer, index) => {
      for (const patch of patches[index] ?? []) {
        next = created(patch) && next !== "" ? false : applyPatch(next, patch);
        if (next === false) throw new Error(layer.error(relative));
      }
    });
    if (next !== current) writes.push([target, next === "" && [...held, ...patches].flat().some(created) ? null : next]);
  }
  if (dryRun) return;
  if (writes.length) beforePatchWrite?.();
  // Rename rather than mutate package-manager cache hardlinks.
  for (const [target, next] of writes) {
    if (next === null) { fs.rmSync(target, { force: true }); continue; }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const temporary = `${target}.spark-${process.pid}.tmp`;
    fs.writeFileSync(temporary, next); fs.renameSync(temporary, target);
  }
}

function stamp(file, installed, update) {
  const manifest = readManifest(file);
  manifest.spark ??= {};
  update(manifest);
  const root = fs.realpathSync(path.dirname(file));
  const pkg = installed.find(pkg => pkg.root === root);
  if (pkg) pkg.json = manifest;
  const serialized = JSON.stringify(manifest, null, 2) + "\n";
  if (fs.readFileSync(file, "utf8") !== serialized) {
    const temporary = `${file}.spark-${process.pid}.tmp`;
    fs.writeFileSync(temporary, serialized); fs.renameSync(temporary, file);
  }
}

function nativePatchInventory(sparkFile, hasCamera) {
  const directory = path.dirname(sparkFile);
  const patchesRoot = bundledPatches(sparkFile);
  const pins = {};
  if (hasCamera) {
    const cameraPins = JSON.parse(fs.readFileSync(path.join(patchesRoot, "camera/upstream.json"), "utf8"));
    for (const name of ["react-native-nitro-modules", ...cameraPackages]) {
      pins[name] = { ...cameraPins[name], patch: `camera/${name}.patch`,
        requires: name === "react-native-vision-camera" ? ["react-native-nitro-modules", "react-native-nitro-image"] : ["react-native-nitro-modules"] };
    }
  }
  const integrations = path.join(patchesRoot, "dependencies.json");
  if (fs.existsSync(integrations)) Object.assign(pins, JSON.parse(fs.readFileSync(integrations, "utf8")));
  const source = sourceFor(directory);
  if (source) {
    for (const [name, library] of Object.entries(source.registry.libraries)) {
      if (library.kind === "patch" && (!cameraPackages.includes(name) && name !== "react-native-nitro-modules" || hasCamera)) {
        pins[name] ??= library.versions[0];
      }
    }
  }
  // SDK adapters belong to this binary release, even when the optional patch registry updates.
  const adapters = {};
  const requirements = readManifest(sparkFile).spark?.nativePatchRequirements?.packages;
  const bundled = requirements && bundledSource(directory);
  if (bundled) for (const [name, requirement] of Object.entries(requirements)) {
    const entry = selectPatch(bundled.registry.libraries[name], requirement.version, bundled.sparkVersion);
    const patch = entry?.sdkPatch ?? entry?.patch;
    if (!patch || (entry.sdkSha256 ?? entry.sha256) !== requirement.patchHash) throw new Error(`Missing matching SDK patch for ${name}`);
    adapters[name] = { ...requirement, bytes: () => readPatch(source ?? bundled, { patch, sha256: requirement.patchHash }) };
    // Nitro’s full SDK diff already includes both camera hunks.
    pins[name] = adapters[name];
  }
  return { pins, patchesRoot: source?.directory ?? patchesRoot, source, adapters };
}

function patchBytes(inventory, name, pin) {
  const { source, patchesRoot, adapters } = inventory;
  if (adapters[name]) return adapters[name].bytes();
  return source ? readPatch(source, pin) : fs.readFileSync(path.join(patchesRoot, pin.patch));
}

// A conflict must stop preparation before any files in this package change.
function withFixes(text, fix) {
  return fix ? (text ?? "") + fix : text;
}

// Use the same file checks as preparation, but never write patches or receipts into node_modules.
function appPatchIssues(root) {
  const manifestFile = path.join(root, "package.json");
  if (!fs.existsSync(manifestFile)) return [];
  const app = readManifest(manifestFile);
  if (app.name === "@legendapp/spark") return [];
  const ownPatches = appPatchEntries(root, app);
  if (!ownPatches.length) return [];
  const req = createRequire(manifestFile);
  let inventory, fixes = {};
  try {
    const sparkFile = req.resolve("@legendapp/spark/package.json");
    fixes = libraryFixes(sparkFile);
    const dependencies = { ...readManifest(sparkFile).dependencies, ...app.dependencies, ...app.devDependencies, ...app.optionalDependencies };
    inventory = nativePatchInventory(sparkFile, cameraPackages.some(name => dependencies[name]));
  } catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }
  const issues = [];
  for (const [name, own] of ownPatches) {
    const remove = `Remove ${own.file}${own.thirdParty ? " and its package-manager patch declaration (patchedDependencies, if listed)" : ""}`;
    const redo = `${remove}, reinstall ${name}, then run spark patch ${name} to recreate the app patch.`;
    let file;
    try { file = resolveManifest(req, name); }
    catch (error) {
      if (error.code !== "MODULE_NOT_FOUND") throw error;
      issues.push(`${own.file} patches ${name}, which isn't installed.\n  Fix: ${remove}, or install ${name}${own.version ? `@${own.version}` : ""}.`);
      continue;
    }
    const manifest = readManifest(file);
    if (own.version && own.version !== manifest.version) {
      issues.push(`${own.file} patches ${name}@${own.version}, but ${manifest.version} is installed.\n  Fix: ${redo}`);
      continue;
    }
    const candidate = !inventory?.adapters[name] && inventory?.source?.registry.libraries[name]?.kind === "patch"
      ? selectPatch(inventory.source.registry.libraries[name], manifest.version, inventory.source.sparkVersion) : inventory?.pins[name];
    const pin = candidate?.version === manifest.version ? candidate : undefined;
    // Package-manager patches on other libraries remain the package manager's responsibility.
    if (own.thirdParty && !pin && !Object.hasOwn(fixes[name] ?? {}, manifest.version)) continue;
    const packageRoot = fs.realpathSync(path.dirname(file));
    const enabled = app.spark?.patches?.[name] !== false, kept = file => fs.existsSync(path.join(packageRoot, file)) ? fs.readFileSync(path.join(packageRoot, file), "utf8") : undefined;
    const text = pin && enabled ? patchBytes(inventory, name, pin).toString("utf8") : undefined;
    try {
      const spark = withFixes(text, enabled ? fixes[name]?.[manifest.version] : undefined);
      layerPatches(packageRoot, name, [
        { text: spark, applied: kept(".spark-base.patch"), apply: enabled && !!spark, error: relative => `${own.file} conflicts with Spark's ${name} patch at ${relative}.` },
        { text: own.bytes.toString("utf8"), applied: kept(".spark-app.patch"), apply: true,
          error: relative => `${own.file} ${enabled && pin ? `conflicts with Spark's ${name} patch` : "cannot apply"} at ${relative}.` },
      ], { dryRun: true });
    } catch (error) { issues.push(`${error.message}\n  Fix: ${redo}`); }
  }
  return issues;
}

// Metro scans platform configs even when Expo excludes RNW from autolinking.
function guardWindowsConfig(root, app = readManifest(path.join(root, "package.json")), installed = []) {
  if (!desktopPatchesEnabled(root)) return;
  const name = "react-native-windows";
  const req = createRequire(path.resolve(root, "package.json"));
  const declares = pkg => app.dependencies?.[pkg] || app.devDependencies?.[pkg] || app.peerDependencies?.[pkg];
  const resolve = (owner, pkg) => {
    try { return resolveManifest(owner, pkg); }
    catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }
  };
  const direct = declares(name) && resolve(req, name);
  const guard = file => {
    const copy = desktopCopy(root, name, path.dirname(file), installed);
    guardWindowsDirectory(copy);
    return copy;
  };
  if (direct) return guard(direct);

  // The macOS starter gets RNW through Expo Desktop. Resolve from its owner so
  // nested installs work and unrelated workspace packages stay untouched.
  const template = "expo-desktop-template-bare-minimum";
  const file = declares(template) && resolve(req, template);
  if (file && readManifest(file).dependencies?.[name]) {
    const transitive = resolve(createRequire(file), name);
    if (transitive) return guard(transitive);
  }
}

function guardWindowsDirectory(directory) {
  const file = path.join(directory, "react-native.config.js");
  if (!fs.existsSync(file)) return;
  const source = fs.readFileSync(file, "utf8");
  const guard = 'if (process.platform !== "win32") { module.exports = {}; } else {\n';
  if (source.startsWith(guard)) return;
  const upstream = source.replace(/^if \(process\.platform !== "win32"\) \{ module\.exports = \{\}; return; \}\n/, "");
  const temporary = `${file}.spark-${process.pid}.tmp`;
  fs.writeFileSync(temporary, guard + upstream + "\n}\n");
  fs.renameSync(temporary, file);
}

function prepareNativePatches(root, installed = []) {
  if (!desktopPatchesEnabled(root)) return {};
  const manifestFile = path.join(root, "package.json");
  if (!fs.existsSync(manifestFile)) return {};
  const app = readManifest(manifestFile);
  const usesSpark = app.name === "@legendapp/spark" || !!app.dependencies?.["@legendapp/spark"] || !!app.devDependencies?.["@legendapp/spark"];
  if (!usesSpark) return {};
  const windows = guardWindowsConfig(root, app, installed);
  validatePackageSettings(app.spark, root);
  assertRegistryVersions(root);
  const appRequire = createRequire(manifestFile);
  let sparkFile;
  try { sparkFile = appRequire.resolve("@legendapp/spark/package.json"); }
  catch (error) { if (error.code === "MODULE_NOT_FOUND") return {}; throw error; }
  const spark = readManifest(sparkFile);
  const dependencies = { ...spark.dependencies, ...app.dependencies, ...app.devDependencies };
  for (const name of [...cameraPackages, ...optionalBackends]) {
    if (app.optionalDependencies?.[name] || installed.some(pkg => pkg.name === name)) dependencies[name] = true;
  }
  const currentSource = sourceFor(root), fixes = libraryFixes(sparkFile);
  const libraries = { ...fixes, ...currentSource?.registry.libraries };
  const registryPackages = Object.keys(libraries).length ? installedRegistryPackages(root, { registry: { libraries } }) : [];
  const hasCamera = cameraPackages.some(name => dependencies[name] || registryPackages.some(pkg => pkg.name === name));
  const inventory = nativePatchInventory(sparkFile, hasCamera);
  const { pins, adapters, source } = inventory;
  if (source) {
    for (const pkg of registryPackages) {
      if (!adapters[pkg.name] && (source.registry.libraries[pkg.name]?.kind !== "patch" || pkg.name === "react-native-nitro-modules" && !hasCamera)) continue;
      dependencies[pkg.name] = true;
      pins[pkg.name] ??= source.registry.libraries[pkg.name].versions[0];
      if (!installed.some(entry => entry.root === pkg.root)) installed.push({ name: pkg.name, root: pkg.root, json: readManifest(pkg.file) });
    }
  }
  for (const name of Object.keys(app.spark?.patches ?? {})) if (!Object.hasOwn(source?.registry.libraries ?? pins, name) && !Object.hasOwn(fixes, name)) throw new SparkError(`Unknown package.json spark.patches package: ${name}`, "E_UNSUPPORTED_OPTION");
  const active = Object.keys(pins).filter(name => dependencies[name] ||
    (hasCamera && name === "react-native-nitro-modules") ||
    (dependencies["react-native-vision-camera"] && name === "react-native-nitro-image"));
  const ownPatches = app.name === "@legendapp/spark" ? {} : appPatches(root, app);
  const appPatch = (name, version) => {
    const own = ownPatches[name];
    if (own?.error) throw new Error(own.error);
    if (own?.version && own.version !== version) throw new Error(`${own.file} patches ${name}@${own.version}, but ${version} is installed. Redo it with spark patch ${name}.`);
    return own;
  };
  // The package keeps the app patch it carries, so an edited or removed patch is undone in place.
  const layerApp = (packageRoot, name, spark, own, error) => {
    const kept = path.join(packageRoot, ".spark-app.patch");
    const applied = fs.existsSync(kept) ? fs.readFileSync(kept, "utf8") : undefined;
    const text = own ? own.bytes.toString("utf8") : applied;
    layerPatches(packageRoot, name, [spark, text !== undefined && { text, applied, apply: !!own, error }]);
    if (!own) fs.rmSync(kept, { force: true });
    else if (applied !== text) fs.writeFileSync(kept, own.bytes);
  };
  // Layers Spark's patch and fixes under the app's patch. Returns what of Spark's the package now holds.
  const layerSpark = (packageRoot, name, version, text, enabled, own, error) => {
    const kept = path.join(packageRoot, ".spark-base.patch");
    const applied = fs.existsSync(kept) ? fs.readFileSync(kept, "utf8") : undefined;
    const spark = withFixes(text, enabled ? fixes[name]?.[version] : undefined);
    const apply = enabled && spark !== undefined;
    // Without Spark's patch, a package manager's patch stays the package manager's.
    if (!apply && applied === undefined && text === undefined && own?.thirdParty) return;
    layerApp(packageRoot, name, { text: spark, applied, apply, error }, own,
      relative => `Cannot apply ${own.file} to ${relative}${apply ? " on top of Spark's patch" : ""}. Redo it with spark patch ${name}.`);
    if (!apply) return void fs.rmSync(kept, { force: true });
    fs.writeFileSync(kept, spark);
    return spark;
  };
  const layered = new Set(), skipped = new Set();
  const queue = [appRequire, createRequire(sparkFile)].map(req => ({ req, optionalOnly: false }));
  if (source || hasCamera || optionalBackends.some(name => dependencies[name])) queue.push(...installed.map(pkg => ({ req: createRequire(path.join(pkg.root, "package.json")), optionalOnly: true })));
  // Resolving from unrelated installed modules can find another workspace's copy.
  const adapterRoots = new Set(registryPackages.filter(pkg => adapters[pkg.name]).map(pkg => pkg.root));
  const visited = new Set();
  const packages = {}, primary = new Map();
  for (const { req, optionalOnly } of queue) {
    for (const name of active) {
      if (optionalOnly && !source && name !== "react-native-nitro-modules" && !cameraPackages.includes(name) && !optionalBackends.includes(name)) continue;
      let file;
      try { file = resolveManifest(req, name); }
      catch (error) {
        if (error.code !== "MODULE_NOT_FOUND") throw error;
        continue;
      }
      if (!fs.existsSync(file)) throw new Error(`Spark needs ${name}@${pins[name].version}. Finish installing dependencies before native preparation.`);
      const original = fs.realpathSync(path.dirname(file));
      if (visited.has(original) || adapters[name] && !adapterRoots.has(original)) continue;
      visited.add(original);
      const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
      const library = source?.registry.libraries[name];
      const pin = library && !adapters[name] ? selectPatch(library, manifest.version, source.sparkVersion) : pins[name];
      if ((!pin || adapters[name] && manifest.version !== adapters[name].version) && patchDisabled(root, name, file)) { skipped.add(name); continue; }
      if (!pin) throw new Error(`No compatible Spark patch for ${name}@${manifest.version}. Run spark doctor.`);
      if (pin.optional && manifest.version !== pin.version) {
        if (patchDisabled(root, name, file)) continue;
        throw new Error(`Spark's desktop patch for ${name} needs ${pin.version}; found ${manifest.version}. Install ${name}@${pin.version}, then retry.`);
      }
      if (manifest.version !== pin.version) {
        const owner = readManifest(req.resolve("./package.json"));
        throw new Error(`Spark needs ${name}@${pin.version}; found ${manifest.version} at ${original}, required by ${owner.name ?? root}. Add an override/resolution for the pinned version.`);
      }
      const packageRoot = desktopCopy(root, name, original, installed, primary);
      packages[name] ??= { root: packageRoot };
      queue.push({ req: createRequire(file), optionalOnly });

      const own = appPatch(name, manifest.version);
      const ownRoot = own && path.resolve(root);
      const enabled = !patchDisabled(root, name, file);
      if (!enabled) warnOnce(`Spark's ${name} patch is disabled by spark.patches in package.json; desktop support for ${name} isn't guaranteed.`);
      if (own?.thirdParty) warnOnce(`Spark applies its ${name} patch first, then ${own.file}.`);
      const applied = layerSpark(packageRoot, name, manifest.version, enabled ? patchBytes(inventory, name, pin).toString("utf8") : undefined, enabled, own,
        relative => `Cannot apply Spark's ${name} patch to ${relative}. Reinstall dependencies before retrying.`);
      layered.add(name);
      layered.add(packageRoot);
      stamp(path.join(packageRoot, "package.json"), installed, manifest => {
        if (adapters[name]) {
          if (applied) {
            manifest.spark.sdk = true;
            const { version, patchHash, upstreamIntegrity, upstreamRevision } = adapters[name];
            manifest.spark.workspacePatch = { schema: 1, version, patchHash, upstreamIntegrity, upstreamRevision };
          } else delete manifest.spark.workspacePatch;
        } else if (name !== "react-native-nitro-modules" && !pin.optional) {
          manifest.spark.sdk = true;
          manifest.spark.requires = pin.requires ?? [];
        }
        manifest.spark.dependencyPatch = { schema: 1, version: pin.version, patchHash: applied && hash(applied),
          appPatchHash: own && hash(own.bytes), appRoot: ownRoot, upstreamIntegrity: pin.integrity };
      });
    }
  }
  // Libraries for which Spark only has fixes, in the versions they were made for.
  for (const { name, version, file, root: original } of registryPackages) {
    if (pins[name] || !Object.hasOwn(fixes[name] ?? {}, version)) continue;
    const own = ownPatches[name] && [undefined, version].includes(ownPatches[name].version) ? appPatch(name, version) : undefined;
    const packageRoot = desktopCopy(root, name, original, installed, primary);
    const ownRoot = own && path.resolve(root);
    const applied = layerSpark(packageRoot, name, version, undefined, !patchDisabled(root, name, file), own, relative => `Cannot apply Spark's fixes for ${name} to ${relative}.`);
    layered.add(packageRoot);
    stamp(path.join(packageRoot, "package.json"), installed, manifest => {
      if (applied || own && !own.thirdParty) manifest.spark.dependencyPatch = { schema: 1, version, patchHash: applied && hash(applied), appPatchHash: own && hash(own.bytes), appRoot: ownRoot };
      else delete manifest.spark.dependencyPatch;
      if (!Object.keys(manifest.spark).length) delete manifest.spark;
    });
  }
  // App patches for libraries Spark doesn't patch apply alone; package managers own their own patches.
  for (const [name, own] of Object.entries(ownPatches)) {
    if (own.thirdParty || layered.has(name)) continue;
    let file;
    try { file = resolveManifest(appRequire, name); }
    catch (error) {
      if (error.code !== "MODULE_NOT_FOUND") throw error;
      warnOnce(`${own.file} patches ${name}, which isn't installed.`);
      continue;
    }
    const manifest = readManifest(file), { version } = manifest, packageRoot = desktopCopy(root, name, path.dirname(file), installed, primary);
    appPatch(name, version);
    if (layered.has(packageRoot)) continue;
    const ownRoot = own && path.resolve(root);
    layered.add(packageRoot);
    layerApp(packageRoot, name, undefined, own, relative => `Cannot apply ${own.file} to ${relative}. Reinstall dependencies or redo it with spark patch ${name}.`);
    stamp(path.join(packageRoot, "package.json"), installed, manifest => { manifest.spark.dependencyPatch = { schema: 1, version, appPatchHash: hash(own.bytes), appRoot: ownRoot }; });
  }
  // Older installs left patch layers in shared RNW. Strip them from the
  // guard-only copy before cleanup can discard it during native discovery.
  if (windows && !layered.has(windows)) {
    layerSpark(windows, "react-native-windows", undefined, undefined, false);
    layered.add(windows);
  }
  const sdk = createRequire(sparkFile);
  const copies = new Map();
  for (const [original, copy] of desktopEntries(root)) {
    if (!layered.has(copy) && (fs.existsSync(path.join(copy, ".spark-app.patch")) ||
        fs.existsSync(path.join(copy, ".spark-base.patch")) || !fs.existsSync(original))) {
      fs.rmSync(copy, { recursive: true });
    } else copies.set(original, copy);
  }
  for (const [original, copy] of copies) {
    if (layered.has(copy)) linkDependencies(original, copy, sdk, copies);
  }
  for (const name of active) {
    if (!packages[name] && !skipped.has(name) && !pins[name].optional && app.spark?.patches?.[name] !== false) throw new Error(`Spark needs ${name}@${pins[name].version}. Finish installing dependencies before native preparation.`);
  }
  return packages;
}

// RN macOS 0.83 declares UIApplication itself, so Expo's guarded duplicate breaks the build.
// The 55 template's Podfile removes it during pod install, after Spark fingerprints
// expo-modules-core; remove it first so the native fingerprint stays stable.
function expoCorePatch(expo, part) {
  const version = readManifest(path.join(expo, "package.json")).version;
  if (version !== "55.0.27") throw new Error("Spark requires expo-modules-core@55.0.27 for this macOS build.");
  return { text: fs.readFileSync(path.join(__dirname, "required", `expo-modules-core@${version}-${part}.patch`), "utf8"),
    apply: true, error: relative => `expo-modules-core@${version} source changed at ${relative}. Restore the pinned sources and retry.` };
}

function removeExpoApplicationAlias(rn, expo) {
  const compat = path.join(rn, "ReactApple/Libraries/RCTUIKit/RCTUIKitCompat.h");
  if (fs.existsSync(compat) && fs.readFileSync(compat, "utf8").includes("@compatibility_alias UIApplication NSApplication;")) {
    layerPatches(expo, "expo-modules-core", [expoCorePatch(expo, "alias")]);
  }
}

function patchExpoComputerName(expo) {
  // Earlier SDKs installed just the name fix. Recognize either installation.
  layerPatches(expo, "expo-modules-core", [expoCorePatch(expo, "name"), expoCorePatch(expo, "fonts")]);
}

// These ABI and platform adaptations are required only when building that platform.
// Use the same conflict checks and hardlink-safe writes as app and optional patches.
function applyRequiredPatch(root, name, version) {
  if (!desktopPatchesEnabled(root)) return;
  const file = resolveManifest(createRequire(path.join(root, "package.json")), name);
  if (!file || readManifest(file).version !== version) throw new Error(`Spark requires ${name}@${version} for this native build.`);
  const folder = desktopCopy(root, name, path.dirname(file));
  linkDependencies(path.dirname(file), folder);
  const text = fs.readFileSync(path.join(__dirname, "required", `${name}@${version}.patch`), "utf8");
  const receipt = path.join(folder, ".spark-required.patch");
  // Before patch receipts, Expo autolinking was edited directly in the installed file.
  const legacy = name === "expo-modules-autolinking" && fs.existsSync(path.join(folder, "build/utils.js")) &&
    fs.readFileSync(path.join(folder, "build/utils.js"), "utf8").includes("if (!entry.isSymbolicLink()) return null;");
  const applied = fs.existsSync(receipt) ? fs.readFileSync(receipt, "utf8") :
    legacy ? text.replace("process.env.SPARK_DESKTOP_AUTOLINK !== 'macos' || ", "") : undefined;
  layerPatches(folder, name, [{ text, applied, apply: true,
    error: relative => `${name}@${version} source changed at ${relative}. Restore the pinned sources and retry.` }]);
  if (text !== applied) fs.writeFileSync(receipt, text);
}

module.exports = { applyRequiredPatch, guardWindowsConfig, guardWindowsDirectory, onPatchWrite, appPatchIssues, prepareNativePatches, removeExpoApplicationAlias, patchExpoComputerName, appPatchEntries, appPatches, layerPatches, resolveManifest, withoutReceipt };
