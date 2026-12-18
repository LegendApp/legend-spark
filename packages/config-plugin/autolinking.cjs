// Expo's file scanner ignores Bun file: dependencies' symlinked podspecs.
const fs = require("node:fs");
const path = require("node:path");
const before = `        return (await fs_1.default.promises.readdir(targetPath, { withFileTypes: true }))
            .filter((entry) => entry.isFile() && filter(entry.name))`;
const after = `        const entries = await fs_1.default.promises.readdir(targetPath, { withFileTypes: true });
        const files = await Promise.all(entries.map(async (entry) => {
            if (!filter(entry.name)) return null;
            if (entry.isFile()) return entry;
            if (!entry.isSymbolicLink()) return null;
            const stat = await fs_1.default.promises.stat(path_1.default.join(targetPath, entry.name)).catch(() => null);
            return stat?.isFile() ? entry : null;
        }));
        return files
            .filter((entry) => entry !== null)`;
function patchAutolinkingSource(source) {
  if (source.includes(after) && !source.includes(before)) return source;
  if (source.split(before).length !== 2 || source.includes(after))
    throw new Error("Expo autolinking source changed; review the symlink compatibility patch before building.");
  return source.replace(before, after);
}
function installAutolinkingPatch(root) {
  const manifest = require.resolve("expo-modules-autolinking/package.json", { paths: [root] });
  const version = JSON.parse(fs.readFileSync(manifest, "utf8")).version;
  if (version !== "55.0.28") throw new Error(`spark's autolinking patch requires expo-modules-autolinking@55.0.28; found ${version}.`);
  const file = path.join(path.dirname(manifest), "build/utils.js");
  const source = fs.readFileSync(file, "utf8");
  const patched = patchAutolinkingSource(source);
  if (source !== patched) {
    const temporary = `${file}.spark-${process.pid}.tmp`;
    fs.writeFileSync(temporary, patched);
    fs.renameSync(temporary, file); // Do not modify package-cache hardlinks.
  }
}
// Packages such as Codex declare iOS for the desktop autolinker in their own
// react-native.config.js, so pass the native selection's exclusions to its CLI.
function excludeNativeModules(podfile, excluded, omitExpoModules = false) {
  // Keep the autolinking scripts for React Native. Only Expo's pod installation
  // is optional. A selection change regenerates the project from the template.
  const expo = /^( *)use_expo_modules! *$/m;
  const skipped = "# spark: omitted Expo native modules";
  if (omitExpoModules && !podfile.includes(skipped)) {
    if (!expo.test(podfile)) throw new Error("The macOS Podfile no longer calls use_expo_modules!; review Spark's Expo native module pruning.");
    podfile = podfile.replace(expo, "$1" + skipped);
  } else if (!omitExpoModules) {
    podfile = podfile.replace(skipped, "use_expo_modules!");
  }
  const call = /use_native_modules!\(config_command(?: \+ \[[^\]]*\])*\)/;
  if (!call.test(podfile)) throw new Error("The macOS Podfile no longer calls use_native_modules!(config_command); review spark's native selection.");
  // RN writes the filtered codegen input beneath sourceDir; Expo's iOS default points at the wrong tree.
  return podfile.replace(call, `use_native_modules!(config_command + ["--source-dir", __dir__] + ${JSON.stringify(excluded.flatMap(name => ["--exclude", name]))})`);
}
module.exports = { patchAutolinkingSource, installAutolinkingPatch, excludeNativeModules };
