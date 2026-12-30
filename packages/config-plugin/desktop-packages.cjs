const { createRequire } = require("node:module");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { desktopPatchesEnabled, resolveManifest } = require("./patch-registry.cjs");

function desktopModules(root, platform = process.env.SPARK_PLATFORM || (process.platform === "win32" ? "windows" : "macos")) {
  if (!["macos", "windows"].includes(platform)) throw new Error("Desktop packages require a desktop platform.");
  return path.join(fs.realpathSync(root), ".spark", platform, "node_modules");
}

function entries(root, platform) {
  const copies = [];
  if (!fs.existsSync(root)) return copies;
  const directory = desktopModules(root, platform);
  if (!fs.existsSync(directory)) return copies;
  function visit(folder, scoped = false) {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
      const copy = path.join(folder, entry.name);
      if (entry.name.startsWith("@") && !scoped) { visit(copy, true); continue; }
      const marker = path.join(copy, ".spark-source.json");
      if (fs.existsSync(marker)) copies.push([JSON.parse(fs.readFileSync(marker, "utf8")).source, copy]);
    }
  }
  visit(directory);
  const instances = path.join(directory, ".instances");
  if (fs.lstatSync(instances, { throwIfNoEntry: false })?.isDirectory()) for (const entry of fs.readdirSync(instances, { withFileTypes: true })) {
    const modules = path.join(instances, entry.name, "node_modules");
    if (entry.isDirectory() && fs.lstatSync(modules, { throwIfNoEntry: false })?.isDirectory()) visit(modules);
  }
  return copies;
}

function packages(root, platform) {
  return new Map(entries(root, platform));
}

// Expo 55 breaks equal-depth ties in favor of packages with fewer node_modules
// ancestors. Give it a local search path while keeping Node's normal layout.
function desktopSearchPath(root, platform) {
  const directory = desktopModules(root, platform);
  const alias = path.join(path.dirname(directory), "packages");
  if (!fs.existsSync(directory)) return alias;
  if (!fs.existsSync(alias)) {
    try { fs.symlinkSync(process.platform === "win32" ? directory : "node_modules", alias, "junction"); }
    catch (error) { if (error.code !== "EEXIST") throw error; }
  }
  if (fs.realpathSync(alias) !== directory) throw new Error(`Unexpected desktop search path: ${alias}`);
  return alias;
}

// Expo resolves search directories before ranking direct dependencies, but
// compares explicit project roots as written. Use the alias to win hoisted ties.
function autolinkingRoot(search, pkg) {
  const modules = path.join(path.dirname(search), "node_modules");
  return pkg.root === path.join(modules, pkg.name) ? path.join(search, pkg.name) : pkg.root;
}

function dependency(req, name) {
  const file = resolveManifest(req, name);
  return file && path.dirname(file);
}

// Preserve isolated dependencies. Spark supplies dependencies added by its patches.
function linkDependencies(source, copy, sdk, copies) {
  const original = createRequire(path.join(source, "package.json"));
  const local = createRequire(path.join(copy, "package.json"));
  const manifest = JSON.parse(fs.readFileSync(path.join(copy, "package.json"), "utf8"));
  for (const name of Object.keys({ ...manifest.dependencies, ...manifest.optionalDependencies, ...manifest.peerDependencies })) {
    if (!packageName.test(name)) continue;
    const upstream = dependency(original, name) || (sdk && dependency(sdk, name));
    const target = copies?.get(upstream) ?? upstream;
    const resolved = dependency(local, name);
    if (target === resolved) continue;
    const link = path.join(copy, "node_modules", name);
    if (fs.lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink()) fs.unlinkSync(link);
    if (!target) continue;
    fs.mkdirSync(path.dirname(link), { recursive: true });
    fs.symlinkSync(target, link, "junction");
  }
}

const packageName = /^(?:@[\w.-]+\/)?[\w-][\w.-]*$/;

const copied = file => !["node_modules", ".git", ".spark"].includes(path.basename(file));

function sourceKey(source) {
  // Resolve symlinks first. Package managers replace installed directories or
  // manifests on reinstall, including pnpm and Bun's nested node_modules.
  const parent = path.dirname(source);
  const modules = path.basename(parent).startsWith("@") ? path.dirname(parent) : parent;
  if (path.basename(modules) === "node_modules") {
    const identity = file => {
      const stat = fs.statSync(file, { bigint: true });
      return `${stat.dev}:${stat.ino}:${stat.ctimeNs}:${stat.size}`;
    };
    return JSON.stringify({ source, directory: identity(source), manifest: identity(path.join(source, "package.json")) });
  }

  // Linked workspaces can change below the root without a reinstall.
  const digest = createHash("sha256");
  function visit(dir) {
    for (const name of fs.readdirSync(dir).sort()) {
      if (!copied(name)) continue;
      const file = path.join(dir, name);
      const stat = fs.lstatSync(file, { bigint: true });
      digest.update(`${file}\0${stat.ino}:${stat.ctimeNs}:${stat.size}\0`);
      if (stat.isDirectory()) visit(file);
    }
  }
  visit(source);
  return JSON.stringify({ source, fingerprint: digest.digest("hex") });
}

// Only the dependency being adapted is copied. Keep Node's normal ancestor lookup
// for peers, and preserve direct dependencies nested by npm or isolated by pnpm.
function desktopCopy(root, name, source, installed = [], primary = new Map()) {
  if (!desktopPatchesEnabled(root)) throw new Error("Cannot prepare desktop dependencies for mobile.");
  if (!packageName.test(name)) throw new Error(`Invalid desktop dependency: ${name}`);
  source = fs.realpathSync(source);
  const directory = desktopModules(root);
  // Keep the app resolution (or first transitive install) visible to autolinking.
  const direct = dependency(createRequire(path.resolve(root, "package.json")), name);
  if (!primary.has(name)) primary.set(name, direct ?? source);
  const copy = primary.get(name) === source ? path.join(directory, name) :
    path.join(directory, ".instances", createHash("sha256").update(source).digest("hex").slice(0, 20), "node_modules", name);
  if (source.startsWith(directory + path.sep) && fs.existsSync(path.join(source, ".spark-source.json"))) return source;
  const project = fs.realpathSync(root);
  for (let dir = copy; dir !== project; dir = path.dirname(dir)) {
    if (fs.lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`Unexpected desktop dependency link: ${dir}`);
  }
  const marker = path.join(copy, ".spark-source.json");
  const key = sourceKey(source);
  if (!fs.existsSync(marker) || fs.readFileSync(marker, "utf8") !== key) {
    fs.mkdirSync(path.dirname(copy), { recursive: true });
    const stage = fs.mkdtempSync(path.join(directory, ".copy-"));
    try {
      fs.cpSync(source, stage, { recursive: true, mode: fs.constants.COPYFILE_FICLONE, verbatimSymlinks: true,
        filter: copied });

      for (const file of ["package.json", ".spark-base.patch", ".spark-required.patch", ".spark-app.patch"]) {
        if (fs.lstatSync(path.join(stage, file), { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`Unexpected symlink in ${name}: ${file}`);
      }
      fs.writeFileSync(path.join(stage, ".spark-source.json"), key, { flag: "wx" });
      if (fs.existsSync(copy)) {
        if (!fs.existsSync(marker)) throw new Error(`Unexpected directory at ${copy}`);
        fs.rmSync(copy, { recursive: true });
      }
      try { fs.renameSync(stage, copy); }
      catch (error) {
        if (!fs.existsSync(marker) || fs.readFileSync(marker, "utf8") !== key) throw error;
      }
    } finally { fs.rmSync(stage, { recursive: true, force: true }); }
  }

  const pkg = installed.find(pkg => pkg.root === source);
  if (pkg) pkg.root = copy;
  return copy;
}

module.exports = { autolinkingRoot, desktopModules, desktopSearchPath, desktopCopy, packages, entries, linkDependencies };
