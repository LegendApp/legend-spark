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

// Both autolinkers give explicit search paths precedence over recursive discovery.
// Resolve paths relative to the generated Podfile so moving an app still works.
function desktopPodfile(source, relative) {
  const modules = `File.expand_path(${JSON.stringify(relative).replace(/#\{/g, "\\#{")}, __dir__)`;
  const cli = /'npx',\s*'expo-modules-autolinking',/;
  const host = /^react_native_macos_path = Pathname\.new\([\s\S]*?^\)\.relative_path_from\(__dir__\)\.to_path/m;
  if (!cli.test(source) || !host.test(source)) {
    throw new Error("Unexpected macOS Podfile. Check the desktop dependency paths before installing pods.");
  }
  return source
    .replace(host, "react_native_macos_path = Pathname.new(File.join(spark_modules, 'react-native-macos')).relative_path_from(__dir__).to_path")
    .replace(cli, "'node', File.join(spark_modules, 'expo-modules-autolinking/bin/expo-modules-autolinking.js'),")
    .replace("'react-native-config',", "'react-native-config', spark_modules,")
    .replace(/^( *)use_expo_modules! *$/m, "$1use_expo_modules!(:searchPaths => [spark_modules])")
    .replace(/    # RN macOS 0\.83 already declares[\s\S]*?(?=    # react_native_post_install)/, "")
    .replace(/^/, `spark_modules = ${modules}\n`);
}
module.exports.desktopPodfile = desktopPodfile;
