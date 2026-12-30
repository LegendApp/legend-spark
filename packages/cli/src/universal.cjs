const path = require("node:path");
const { desktopSearchPath, desktopModules } = require("@legendapp/spark-desktop-config/desktop-packages.cjs");
const fs = require("node:fs");
const { readConfig, statePath } = require("@legendapp/spark-desktop-config/config.cjs");

exports.nativeConfig = root => {
  const { expo } = readConfig(root);
  const platform = expo.platforms[0];
  const platforms = process.platform === "win32" ? {} : { windows: { npmPackageName: "react-native-windows" } };
  // Expo autolinking and React Native codegen have separate exclusion inputs.
  // An excluded desktop provider must not enter an iOS module registry either.
  const excluded = (expo.autolinking?.exclude ?? []).map(name => [name, { platforms: { ios: null, macos: null, android: null, windows: null } }]);
  if (!["macos", "windows"].includes(platform)) return { platforms, dependencies: Object.fromEntries(excluded) };
  require("@legendapp/spark-desktop-config/native-patches.cjs").prepareNativePatches(root);
  const file = statePath(root, "native-selection.json");
  const selection = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : { included: [], excluded: [] };
  const search = desktopSearchPath(root, platform);
  const modules = desktopModules(root, platform);
  const dependencies = Object.fromEntries([
    ...selection.included.map(p => [p.name, { root: p.root === path.join(modules, p.name) ? path.join(search, p.name) : p.root }]),
    ...selection.excluded.map(name => [name, { platforms: { ios: null, macos: null, android: null, windows: null } }]),
    ...excluded,
  ]);
  // Expo also invokes autolinking without the Podfile's search paths during prebuilt module discovery.
  const windows = path.join(search, "react-native-windows");
  if (fs.existsSync(windows)) dependencies["react-native-windows"] = { ...dependencies["react-native-windows"], root: windows };
  return { platforms, dependencies };
};

exports.metroConfig = root => {
  const platform = readConfig(root).expo.platforms[0];
  if (["ios", "android", "web"].includes(platform)) {
    return require(require.resolve("expo/metro-config", { paths: [root] })).getDefaultConfig(root);
  }
  require("@legendapp/spark-desktop-config/native-patches.cjs").guardWindowsConfig(root);
  const config = require(require.resolve("expo-desktop-metro-config", { paths: [root] })).makeMetroConfig(root);
  return require("./metro.cjs").withDesktop(config);
};
