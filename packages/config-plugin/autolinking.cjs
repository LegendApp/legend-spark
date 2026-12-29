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
module.exports = { excludeNativeModules };
