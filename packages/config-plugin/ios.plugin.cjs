const { readFileSync } = require("node:fs");
const { CodeGenerator, withAppDelegate, withInfoPlist } = require("@expo/config-plugins");

const tag = "spark-scene-delegate";
const startup = /\n#if os\(iOS\) \|\| os\(tvOS\)\n {4}window = UIWindow\(frame: UIScreen\.main\.bounds\)\n {4}factory\.startReactNative\(\n {6}withModuleName: "main",\n {6}in: window,\n {6}launchOptions: launchOptions\)\n#endif\n/;

function addSceneDelegate(contents) {
  const added = contents.includes(`@generated begin ${tag} -`);
  if (!added && !startup.test(contents)) throw new Error("Spark can't add the scene life cycle iOS 27 needs to this AppDelegate. Add it yourself and declare UIApplicationSceneManifest in expo.ios.infoPlist, and Spark leaves both alone.");
  return CodeGenerator.mergeContents({
    src: contents.replace(startup, ""),
    newSrc: readFileSync(require.resolve("@legendapp/spark-desktop-host/SparkSceneDelegate.swift"), "utf8").trimEnd(),
    tag, anchor: /^class ReactNativeDelegate:/, offset: 0, comment: "//",
  }).contents;
}

// Apps built with the iOS 27 SDK do not launch without scenes, and Expo SDK 55's template starts React Native without one.
module.exports = function withSparkIOS(config) {
  if (config.ios?.infoPlist?.UIApplicationSceneManifest) return config;
  config = withInfoPlist(config, mod => {
    mod.modResults.UIApplicationSceneManifest = {
      UIApplicationSupportsMultipleScenes: false,
      UISceneConfigurations: { UIWindowSceneSessionRoleApplication: [{ UISceneDelegateClassName: "SparkSceneDelegate" }] },
    };
    return mod;
  });
  return withAppDelegate(config, mod => {
    mod.modResults.contents = addSceneDelegate(mod.modResults.contents);
    return mod;
  });
};
