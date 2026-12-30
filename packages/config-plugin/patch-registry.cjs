const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { createHash } = require("node:crypto");
const { createRequire } = require("node:module");
const { spawnSync } = require("node:child_process");
const { validatePackageSettings } = require("./validation.cjs");

// An install or Expo config read has no implicit desktop target in a shared project.
function desktopPatchesEnabled(root, install = false) {
  const target = process.env.SPARK_PLATFORM;
  if (target && target !== "macos" && target !== "windows") return false;
  if (target && !install) return true;
  const desktop = path.join(root, "desktop.config.json");
  const app = path.join(root, "app.json");
  try {
    const config = fs.existsSync(desktop) ? read(desktop) : undefined;
    if (config?.extends) return false;
    const platforms = config ? config.platforms ?? ["macos"] : fs.existsSync(app) && read(app).expo?.platforms;
    if (platforms) return Array.isArray(platforms) && platforms.length > 0 && platforms.every(p => p === "macos" || p === "windows");
  } catch (error) {
    // Let the config loader report invalid input. Never infer desktop from it during install.
    if (error instanceof SyntaxError) return false;
    throw error;
  }
  return !install;
}

const sources = new Map();
const offeredUpgrades = new Set();
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const read = file => JSON.parse(fs.readFileSync(file, "utf8"));
const exact = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?$/;
function compareVersions(a, b) {
  if (!exact.test(a) || !exact.test(b)) throw new Error(`Expected exact version: ${a}, ${b}`);
  const [av, ap] = a.split("-", 2), [bv, bp] = b.split("-", 2);
  const an = av.split(".").map(Number), bn = bv.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (an[i] !== bn[i]) return an[i] > bn[i] ? 1 : -1;
  if (ap === undefined || bp === undefined) return ap === bp ? 0 : ap === undefined ? 1 : -1;
  const aa = a.slice(av.length + 1).split("."), bb = b.slice(bv.length + 1).split(".");
  for (let i = 0; i < Math.max(aa.length, bb.length); i++) {
    if (aa[i] === bb[i]) continue;
    if (aa[i] === undefined || bb[i] === undefined) return aa[i] === undefined ? -1 : 1;
    const na = /^\d+$/.test(aa[i]), nb = /^\d+$/.test(bb[i]);
    if (na !== nb) return na ? -1 : 1;
    return na ? (BigInt(aa[i]) > BigInt(bb[i]) ? 1 : -1) : aa[i] > bb[i] ? 1 : -1;
  }
  return 0;
}
function object(value, fields, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`Malformed patch registry: ${label} must be an object`);
  for (const key of Object.keys(value)) if (fields && !fields.includes(key)) throw new Error(`Malformed patch registry: unknown ${label}.${key}`);
}
function validateRegistry(value) {
  object(value, ["schema", "libraries"], "registry");
  if (value.schema !== 1) throw new Error("Unsupported patch registry schema");
  object(value.libraries, undefined, "libraries");
  for (const [name, library] of Object.entries(value.libraries)) {
    if (!/^(?:@[a-z0-9_.-]+\/)?[a-z0-9_.-]+$/.test(name) || ["__proto__", "constructor", "prototype"].includes(name)) throw new Error(`Invalid registry library: ${name}`);
    object(library, ["kind", "versions"], name);
    if (!["patch", "sdk", "redirect"].includes(library.kind) || !Array.isArray(library.versions) || !library.versions.length) throw new Error(`Malformed patch registry library: ${name}`);
    const seen = new Set();
    for (const entry of library.versions) {
      object(entry, ["version", "minSpark", "patch", "sha256", "integrity", "requires", "optional", "sdkPatch", "sdkSha256"], name);
      if (typeof entry.version !== "string" || typeof entry.minSpark !== "string" || !exact.test(entry.version) || !exact.test(entry.minSpark)) throw new Error(`Registry versions must be exact: ${name}`);
      const key = `${entry.version}@${entry.minSpark}`;
      if (seen.has(key)) throw new Error(`Duplicate registry patch: ${name}@${key}`);
      seen.add(key);
      if (library.kind === "redirect") {
        if (entry.patch !== undefined || entry.sha256 !== undefined) throw new Error(`Redirect ${name} cannot declare a patch`);
      } else if (typeof entry.patch !== "string" || !/^[A-Za-z0-9@+_.-]+(?:\/[A-Za-z0-9@+_.-]+)*\.patch$/.test(entry.patch) || entry.patch.split("/").some(part => part === "..") || typeof entry.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(entry.sha256)) throw new Error(`Invalid registry patch path/hash: ${name}`);
      if (entry.sdkPatch !== undefined || entry.sdkSha256 !== undefined) {
        if (typeof entry.sdkPatch !== "string" || !/^workspace\/[A-Za-z0-9@+_.-]+\.patch$/.test(entry.sdkPatch) || typeof entry.sdkSha256 !== "string" || !/^[a-f0-9]{64}$/.test(entry.sdkSha256)) throw new Error(`Invalid SDK patch metadata: ${name}`);
      }
      if (entry.optional !== undefined && typeof entry.optional !== "boolean") throw new Error(`Invalid optional metadata: ${name}`);
      if (entry.integrity !== undefined && (typeof entry.integrity !== "string" || !entry.integrity.startsWith("sha512-"))) throw new Error(`Invalid integrity metadata: ${name}`);
      if (entry.requires !== undefined && (!Array.isArray(entry.requires) || entry.requires.some(dep => typeof dep !== "string" || !dep.length) || new Set(entry.requires).size !== entry.requires.length)) throw new Error(`Invalid requires metadata: ${name}`);
    }
  }
  return value;
}
function selectPatch(library, version, sparkVersion) {
  return library.versions.filter(entry => entry.version === version && compareVersions(entry.minSpark, sparkVersion) <= 0)
    .sort((a, b) => compareVersions(b.minSpark, a.minSpark))[0];
}
// An install can move a dependency between nested and hoisted paths during
// this process. Node caches require.resolve results across those moves.
function resolveManifest(req, name) {
  for (const base of req.resolve.paths(name) ?? []) {
    const file = path.join(base, name, "package.json");
    if (fs.existsSync(file)) return fs.realpathSync(file);
  }
}
function bundledSource(root) {
  const req = createRequire(path.join(root, "package.json"));
  const self = read(path.join(root, "package.json"));
  const sparkFile = self.name === "@legendapp/spark" ? path.join(root, "package.json") : resolveManifest(req, "@legendapp/spark");
  if (!sparkFile) return undefined;
  const spark = read(sparkFile);
  if (!spark.spark?.bundledModuleRoot && fs.realpathSync(sparkFile) !== fs.realpathSync(path.resolve(__dirname, "../desktop/package.json"))) return undefined;
  const directory = bundledPatches(sparkFile), file = path.join(directory, "registry.json");
  if (!fs.existsSync(file)) return undefined;
  return { registry: validateRegistry(read(file)), directory, sha: "bundled", sparkVersion: spark.version, sparkFile: fs.realpathSync(sparkFile) };
}
function sourceFor(root) {
  const bundled = bundledSource(root);
  if (!bundled) return undefined;
  if (sources.has(bundled.sparkFile)) return sources.get(bundled.sparkFile);
  if (process.env.SPARK_PATCH_REGISTRY_SOURCE) {
    const selected = JSON.parse(process.env.SPARK_PATCH_REGISTRY_SOURCE);
    object(selected, ["sparkFile", "sha", "directory"], "source");
    if (!/^[a-f0-9]{40}$/.test(selected.sha) || typeof selected.directory !== "string" || !path.isAbsolute(selected.directory) || path.basename(selected.directory) !== selected.sha) throw new Error("Invalid inherited patch registry source");
    if (selected.sparkFile === bundled.sparkFile) {
      const source = { ...bundled, cache: path.dirname(selected.directory), registry: validateRegistry(read(path.join(selected.directory, "registry.json"))), directory: selected.directory, sha: selected.sha };
      sources.set(bundled.sparkFile, source);
      return source;
    }
  }
  return bundled;
}
const cacheRoot = () => path.join(process.env.SPARK_HOME || path.join(os.homedir(), ".spark"), "patch-registry");
// Older SDKs treat <cache>/<sha>/registry.json as proof that every patch is present.
const versionedCache = (root = cacheRoot()) => path.join(root, "v2");
function cachedPatch(source, entry) {
  const local = path.join(bundledPatches(source.sparkFile), entry.patch);
  const blob = path.join(source.cache ?? versionedCache(), "blobs", entry.sha256);
  const memory = source.bytes?.get(entry.sha256);
  if (memory !== undefined) return memory;
  if (fs.existsSync(local)) {
    const bytes = fs.readFileSync(local);
    if (hash(bytes) === entry.sha256) return bytes;
  }
  if (fs.existsSync(blob)) return fs.readFileSync(blob);
}
function readPatch(source, entry) {
  const bytes = cachedPatch(source, entry);
  if (!bytes) throw new Error(`Missing desktop patch ${entry.patch}. Run spark prebuild online to cache it.`);
  if (hash(bytes) !== entry.sha256) throw new Error(`Patch registry hash mismatch: ${entry.patch}`);
  return Buffer.from(bytes);
}
function save(file, bytes) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = fs.mkdtempSync(path.join(path.dirname(file), ".download-"));
  try {
    fs.writeFileSync(path.join(temp, "data"), bytes);
    fs.renameSync(path.join(temp, "data"), file);
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
}

async function get(fetcher, url) {
  const response = await fetcher(url, { redirect: "error", signal: AbortSignal.timeout(10000), headers: { Accept: "application/vnd.github+json" } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

// Optional SDK adapters follow the SDK's exact diff hash, even on newer registry snapshots.
async function loadInstalled(root, source, { fetcher = globalThis.fetch, writeCache = true }) {
  const settings = read(source.sparkFile).spark;
  const sdk = settings?.nativePatchRequirements?.packages ?? {};
  const release = settings?.bundledModuleRoot && path.join(path.dirname(source.sparkFile), settings.bundledModuleRoot, "node_modules/@legendapp/spark-cli/dist/release.json");
  const revision = release && fs.existsSync(release) ? read(release).revision : source.sha;
  if (revision !== "bundled" && !/^[a-f0-9]{40}$/.test(revision)) throw new Error("Invalid Spark patch revision");
  const fixes = optionalFixes(source.sparkFile);
  const libraries = { ...Object.fromEntries(fixes.map(fix => [fix.name, true])), ...sdk, ...source.registry.libraries };
  const bundled = bundledSource(root);
  const wanted = new Map();
  for (const pkg of installedRegistryPackages(root, { registry: { libraries } })) {
    if (patchDisabled(root, pkg.name, pkg.file)) continue;
    const fix = fixes.find(entry => entry.name === pkg.name && entry.version === pkg.version);
    if (fix) wanted.set(fix.sha256, { ...fix, revision });
    const lib = source.registry.libraries[pkg.name];
    if (!sdk[pkg.name] && (!lib || lib.kind === "redirect")) continue;
    const pin = sdk[pkg.name];
    const entry = selectPatch(pin ? bundled.registry.libraries[pkg.name] : lib, pkg.version, source.sparkVersion);
    if (!entry?.patch || pin && pin.version !== pkg.version) continue;
    const selected = pin ? { revision, patch: entry.sdkPatch ?? entry.patch, sha256: pin.patchHash } : entry;
    wanted.set(selected.sha256, selected);
  }
  const bytes = new Map();
  await Promise.all([...wanted.values()].map(async entry => {
    const cached = cachedPatch(source, entry);
    if (cached !== undefined) {
      if (hash(cached) !== entry.sha256) throw Object.assign(new Error(`Patch registry hash mismatch: ${entry.patch}`), { registryMetadata: true });
      return;
    }
    // The GitHub API can be unavailable while raw release files are reachable.
    const commit = entry.revision ?? (source.sha === "bundled" ? revision : source.sha);
    if (commit === "bundled") return readPatch(source, entry);
    const text = await get(fetcher, `https://raw.githubusercontent.com/LegendApp/legend-spark/${commit}/patches/${entry.patch}`);
    if (hash(text) !== entry.sha256) throw Object.assign(new Error(`GitHub patch hash mismatch: ${entry.patch}`), { registryMetadata: true });
    bytes.set(entry.sha256, text);
  }));
  for (const [digest, text] of bytes) {
    if (writeCache) save(path.join(source.cache, "blobs", digest), text);
    else (source.bytes ??= new Map()).set(digest, text);
  }
}

async function fetchRegistry(root, options = {}) {
  const { fetcher = globalThis.fetch, notice = console.warn, writeCache = true } = options;
  const bundled = bundledSource(root);
  if (!bundled) return undefined;
  const cache = versionedCache(options.cache);
  const pointer = path.join(cache, "projects", hash(JSON.stringify([fs.realpathSync(root), bundled.sparkVersion])));
  const current = sourceFor(root);
  if (current.sha !== "bundled" || sources.has(bundled.sparkFile)) {
    await loadInstalled(root, current, options);
    return current;
  }
  let source;
  try {
    const { sha } = JSON.parse(await get(fetcher, "https://api.github.com/repos/LegendApp/legend-spark/commits/main"));
    if (!/^[a-f0-9]{40}$/.test(sha)) throw Object.assign(new Error("Invalid GitHub commit SHA"), { registryMetadata: true });
    const directory = path.join(cache, sha);
    const file = path.join(directory, "registry.json");
    const cached = fs.existsSync(file);
    const text = cached ? fs.readFileSync(file, "utf8") : await get(fetcher, `https://raw.githubusercontent.com/LegendApp/legend-spark/${sha}/patches/registry.json`);
    let registry;
    try { registry = validateRegistry(JSON.parse(text)); }
    catch (error) { throw Object.assign(new Error(`Malformed GitHub patch registry: ${error.message}`), { registryMetadata: true }); }
    source = { ...bundled, registry, sha, directory, cache };
    await loadInstalled(root, source, options);
    if (writeCache) {
      if (!cached) save(file, text);
      const snapshot = JSON.stringify({ sha, digest: hash(text) });
      if (!fs.existsSync(pointer) || fs.readFileSync(pointer, "utf8") !== snapshot) save(pointer, snapshot);
    }
  } catch (error) {
    if (error.registryMetadata) throw error;
    source = { ...bundled, cache };
    if (fs.existsSync(pointer)) {
      const { sha, digest } = read(pointer);
      if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error("Invalid cached patch registry revision");
      const directory = path.join(cache, sha);
      const text = fs.readFileSync(path.join(directory, "registry.json"), "utf8");
      if (hash(text) !== digest) throw new Error("Cached patch registry hash mismatch");
      source = { ...source, sha, directory, registry: validateRegistry(JSON.parse(text)) };
    }
    notice(`Spark patch registry unavailable (${error.message}); using ${source.sha === "bundled" ? "bundled patches" : "cached registry " + source.sha} and verified cache.`);
    await loadInstalled(root, source, options);
  }
  sources.set(bundled.sparkFile, source);
  return source;
}
function bundledPatches(sparkFile) {
  return read(sparkFile).spark?.bundledModuleRoot ? path.join(path.dirname(sparkFile), "patches") : path.resolve(__dirname, "../../patches");
}

// General fixes for libraries that also work without them: patches/fixes/<name>@<version>.patch, with + for / in
// scoped names. Spark pins these separately because older versions read the registry too and would
// refuse other versions of these libraries. Returns the patches by name, then version.
function optionalFixes(sparkFile) {
  const file = path.join(bundledPatches(sparkFile), "fixes.json");
  return fs.existsSync(file) ? read(file) : [];
}
function libraryFixes(sparkFile) {
  const fixes = {}, directory = path.join(bundledPatches(sparkFile), "fixes");
  for (const entry of fs.existsSync(directory) ? fs.readdirSync(directory) : []) {
    const match = /^(.+)@([^@]+)\.patch$/.exec(entry);
    if (match) (fixes[match[1].replace("+", "/")] ??= {})[match[2]] = fs.readFileSync(path.join(directory, entry), "utf8");
  }
  for (const entry of optionalFixes(sparkFile)) {
    const versions = fixes[entry.name] ??= {};
    Object.defineProperty(versions, entry.version, { enumerable: true, get() {
      return readPatch(sourceFor(path.dirname(sparkFile)), entry).toString("utf8");
    } });
  }
  return fixes;
}
function* installedDependencies(root, startup = false) {
  const visited = new Set(), queue = [{ file: fs.realpathSync(path.join(root, "package.json")), app: true }];
  while (queue.length) {
    const { file: real, app } = queue.shift();
    if (visited.has(real)) continue;
    visited.add(real);
    const pkg = read(real), directory = path.dirname(real);
    if (!app) yield { pkg, file: real };
    // Dev startup checks the app and the two owners of the shared native pins.
    // Doctor and builds follow the entire dependency graph.
    if (startup && !app && pkg.name !== "expo" && pkg.name !== "@legendapp/spark") continue;
    const req = createRequire(path.join(directory, pkg.spark?.bundledModuleRoot ?? ".", "package.json"));
    const dependencies = { ...pkg.dependencies, ...pkg.optionalDependencies, ...(app ? pkg.devDependencies : {}), ...Object.fromEntries(Object.keys(pkg.peerDependencies ?? {}).filter(name => !pkg.peerDependenciesMeta?.[name]?.optional).map(name => [name, true])) };
    for (const name of Object.keys(dependencies)) {
      const dependency = resolveManifest(req, name);
      if (dependency) queue.push({ file: dependency, app: false });
    }
  }
}
function installedRegistryPackages(root, source) {
  const found = [];
  for (const { pkg, file } of installedDependencies(root)) {
    if (source.registry.libraries[pkg.name]) found.push({ name: pkg.name, version: pkg.version, file, root: path.dirname(file) });
  }
  return found;
}

// Earlier SDKs modified installed dependencies. An incremental upgrade can retain
// those files even after the lockfile points at an upstream package.
function assertCleanInstallation(root, { startup = false } = {}) {
  checkInstallation(root, startup, false);
}

function checkInstallation(root, startup, repair) {
  root = fs.realpathSync(root);
  const req = createRequire(path.join(root, "package.json"));
  const sdk = resolveManifest(req, "@legendapp/spark");
  // The Spark source workspace deliberately builds its own adapters in place.
  if (!sdk || !read(sdk).spark?.bundledModuleRoot) return;
  const stale = [];
  for (const { pkg, file } of installedDependencies(root, startup)) {
    const receipt = pkg.spark;
    if (receipt?.dependencyPatch?.schema === 1 || receipt?.workspacePatch?.schema === 1 ||
        (receipt?.sdk === true && receipt.patchHash && (receipt.upstreamRevision || receipt.upstreamIntegrity))) {
      stale.push(path.relative(root, path.dirname(file)));
    }
  }
  if (!stale.length) return;
  if (repair && !process.env.SPARK_PATCH_REINSTALL && process.env.npm_config_user_agent?.startsWith("bun/")) {
    const owner = sharedRoot(root, sdk);
    const locked = ["bun.lock", "bun.lockb"].some(file => fs.existsSync(path.join(owner, file)));
    const manager = read(path.join(owner, "package.json")).packageManager?.split("@")[0];
    if (locked && (!manager || manager === "bun") && stale.every(dir => path.resolve(root, dir).startsWith(path.resolve(owner) + path.sep))) {
      console.warn("Spark: reinstalling dependencies patched by an older SDK from the frozen Bun lockfile.");
      const result = spawnSync("bun", ["install", "--force", "--frozen-lockfile"], {
        cwd: owner, stdio: "inherit", env: { ...process.env, SPARK_PATCH_REINSTALL: "1" },
      });
      if (result.error) throw result.error;
      if (result.status !== 0) throw new Error("Spark could not reinstall dependencies from the frozen Bun lockfile.");
      return assertCleanInstallation(root);
    }
  }
  throw new Error(`Stale Spark patches in installed dependencies:\n${stale.sort().join("\n")}\nFix: Stop Metro, move the affected node_modules aside and reinstall from the updated lockfile at the workspace root. Then run spark doctor.`);
}

function sharedRoot(root, file) {
  const normalized = fs.realpathSync(file).split(path.sep), index = normalized.lastIndexOf("node_modules");
  // pnpm's virtual store is beneath the actual shared installation root.
  const first = normalized.indexOf("node_modules");
  const owner = index >= 0 ? normalized.slice(0, first).join(path.sep) || path.parse(file).root : root;
  const realRoot = fs.realpathSync(root);
  return fs.existsSync(path.join(owner, "package.json")) && (realRoot === owner || realRoot.startsWith(owner + path.sep))
    ? path.resolve(root, path.relative(realRoot, owner)) : root;
}
function installCommand(root, name, version) {
  const pkg = read(path.join(root, "package.json"));
  const manager = pkg.packageManager?.split("@")[0] ?? (["pnpm-lock.yaml", "yarn.lock", "bun.lock", "bun.lockb"].find(file => fs.existsSync(path.join(root, file)))?.split(/[.-]/)[0] || "npm");
  if (!["npm", "pnpm", "yarn", "bun"].includes(manager)) throw new Error(`Unsupported package manager: ${manager}`);
  return { manager, command: `${manager} ${manager === "npm" ? "install" : "add"}${manager === "npm" || manager === "yarn" ? " --exact" : " --save-exact"} ${name}@${version}` };
}
function patchDisabled(root, name, file) {
  const app = read(path.join(root, "package.json"));
  const owner = file ? sharedRoot(root, file) : root;
  const settings = read(path.join(owner, "package.json")).spark;
  validatePackageSettings(app.spark, root);
  validatePackageSettings(settings, owner);
  return app.spark?.patches?.[name] === false || settings?.patches?.[name] === false;
}
function registryFindings(root, source = sourceFor(root)) {
  if (!source) return [];
  const app = read(path.join(root, "package.json"));
  validatePackageSettings(app.spark, root);
  const known = { ...libraryFixes(source.sparkFile), ...source.registry.libraries };
  for (const name of Object.keys(app.spark?.patches ?? {})) if (!Object.hasOwn(known, name)) throw new Error(`Unknown package.json spark.patches package: ${name}`);
  const findings = [];
  for (const pkg of installedRegistryPackages(root, source)) {
    const owner = sharedRoot(root, pkg.file), settings = read(path.join(owner, "package.json")).spark;
    validatePackageSettings(settings, owner);
    for (const name of Object.keys(settings?.patches ?? {})) if (!Object.hasOwn(known, name)) throw new Error(`Unknown package.json spark.patches package: ${name}`);
    if (patchDisabled(root, pkg.name, pkg.file)) continue;
    const library = source.registry.libraries[pkg.name];
    const selected = selectPatch(library, pkg.version, source.sparkVersion);
    const latest = library.versions.filter(entry => entry.version === pkg.version).sort((a, b) => compareVersions(b.minSpark, a.minSpark))[0];
    const versions = [...new Set(library.versions.filter(entry => compareVersions(entry.minSpark, source.sparkVersion) <= 0).map(entry => entry.version))].sort((a, b) => compareVersions(b, a));
    if (!selected || latest && compareVersions(latest.minSpark, source.sparkVersion) > 0) {
      const target = versions[0];
      const fix = !selected && target ? installCommand(owner, pkg.name, target).command : "spark upgrade";
      findings.push({ ...pkg, owner, selected, latest, versions, fix, message: selected
        ? `${pkg.name}@${pkg.version} has a newer patch requiring Spark ${latest.minSpark} (installed ${source.sparkVersion}).`
        : `${pkg.name}@${pkg.version} has no patch compatible with Spark ${source.sparkVersion}.` });
    }
  }
  return findings;
}
function assertRegistryVersions(root) {
  const issues = registryFindings(root).filter(issue => !issue.selected);
  if (issues.length) throw new Error(issues.map(issue => `${issue.message}\nFix: cd ${JSON.stringify(issue.owner)} && ${issue.fix}`).join("\n"));
}
async function question(message) {
  const input = require("node:readline/promises").createInterface({ input: process.stdin, output: process.stdout });
  try { return await input.question(message); } finally { input.close(); }
}
async function ensurePatchRegistry(root, options = {}) {
  if (!desktopPatchesEnabled(root)) return;
  object(options, ["fetcher", "cache", "notice", "writeCache", "tty", "ask", "install"], "options");
  // Bun install sets INIT_CWD but may omit npm_lifecycle_event. Keep CLI checks read-only.
  if (process.env.npm_lifecycle_event === "postinstall" || (process.env.INIT_CWD && !process.env.npm_command && !process.env.npm_lifecycle_event)) {
    checkInstallation(root, false, true);
  }
  const source = await fetchRegistry(root, options);
  if (!source) return;
  if (source.sha !== "bundled") process.env.SPARK_PATCH_REGISTRY_SOURCE = JSON.stringify({ sparkFile: source.sparkFile, sha: source.sha, directory: source.directory });
  else delete process.env.SPARK_PATCH_REGISTRY_SOURCE;
  const tty = !process.env.SPARK_PATCH_REINSTALL && (options.tty ?? (!!process.stdin.isTTY && !process.env.CI));
  const ask = options.ask ?? question;
  const install = options.install ?? ((owner, manager) => {
    const result = spawnSync(manager, ["install"], { cwd: owner, stdio: "inherit", shell: process.platform === "win32", env: { ...process.env, SPARK_PATCH_REINSTALL: "1" } });
    if (result.error || result.status !== 0) throw new Error(`Patch version reinstall failed: ${result.error?.message ?? result.status}`);
  });
  const grouped = new Set(), reinstalls = new Map();
  for (const issue of registryFindings(root, source)) {
    const key = `${issue.owner}:${issue.name}`;
    if (grouped.has(key)) continue;
    grouped.add(key);
    const upgradeKey = `${key}:${source.sha}:${issue.latest?.minSpark}`;
    if (issue.latest && compareVersions(issue.latest.minSpark, source.sparkVersion) > 0 && !offeredUpgrades.has(upgradeKey)) {
      offeredUpgrades.add(upgradeKey);
      console.warn(`${issue.message}\nFix: spark upgrade`);
      if (tty && /^y(?:es)?$/i.test((await ask("Run spark upgrade? [y/N] ")).trim())) {
        const cli = createRequire(path.join(path.dirname(source.sparkFile), read(source.sparkFile).spark?.bundledModuleRoot ?? ".", "package.json")).resolve("@legendapp/spark-cli/dist/index.js");
        const result = spawnSync(process.execPath, [cli, "upgrade", "--project", root], { stdio: "inherit" });
        if (result.error || result.status !== 0) throw new Error("spark upgrade failed");
        throw new Error("Spark upgraded. Retry the command with the updated CLI.");
      }
    }
    if (issue.selected) continue;
    const fail = () => new Error(`${issue.message}\nFix: cd ${JSON.stringify(issue.owner)} && ${issue.fix}`);
    if (!tty || process.env.SPARK_PATCH_REINSTALL || !issue.versions.length) throw fail();
    console.log(`${issue.message}\nPatched versions: ${issue.versions.join(", ")}`);
    const answer = (await ask(`Install patched ${issue.name} [${issue.versions[0]}] (version or n to decline)? `)).trim();
    if (/^(n|no)$/i.test(answer)) throw fail();
    const version = answer || issue.versions[0];
    if (!issue.versions.includes(version)) throw new Error(`Choose a listed patched version for ${issue.name}: ${issue.versions.join(", ")}`);
    const ownerFile = path.join(issue.owner, "package.json"), pkg = read(ownerFile);
    let direct = false;
    for (const field of ["dependencies", "devDependencies", "optionalDependencies"]) if (Object.hasOwn(pkg[field] ?? {}, issue.name)) { pkg[field][issue.name] = version; direct = true; }
    if (!direct) (pkg.dependencies ??= {})[issue.name] = version;
    const { manager } = installCommand(issue.owner, issue.name, version);
    const overrides = manager === "yarn" ? (pkg.resolutions ??= {}) : manager === "pnpm" ? ((pkg.pnpm ??= {}).overrides ??= {}) : (pkg.overrides ??= {});
    if (overrides[issue.name] && typeof overrides[issue.name] === "object") overrides[issue.name]["."] = version;
    else overrides[issue.name] = version;
    if (manager === "pnpm") {
      const sdk = read(source.sparkFile);
      const req = createRequire(path.join(path.dirname(source.sparkFile), sdk.spark?.bundledModuleRoot ?? ".", "package.json"));
      const cli = path.dirname(req.resolve("@legendapp/spark-cli/package.json"));
      const { pathToFileURL } = require("node:url");
      const { writePackageConfig } = await import(pathToFileURL(path.join(cli, "dist/package-manager-config.js")).href);
      writePackageConfig(issue.owner, pkg, manager);
    } else fs.writeFileSync(ownerFile, JSON.stringify(pkg, null, 2) + "\n");
    reinstalls.set(issue.owner, manager);
  }
  for (const [owner, manager] of reinstalls) await install(owner, manager);
  assertRegistryVersions(root);
  if (reinstalls.size) await loadInstalled(root, source, options);
}
function patchSourceSHA(root) { return sourceFor(root)?.sha ?? "bundled"; }
module.exports = { assertCleanInstallation, resolveManifest, desktopPatchesEnabled, validateRegistry, compareVersions, selectPatch, bundledSource, sourceFor, fetchRegistry, installedRegistryPackages, registryFindings, assertRegistryVersions, ensurePatchRegistry, patchSourceSHA, patchDisabled, readPatch, bundledPatches, libraryFixes, hash };
