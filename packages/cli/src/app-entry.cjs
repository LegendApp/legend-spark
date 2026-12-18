// @legendapp/spark/app-entry with Expo's registration. On macOS, withDesktop
// substitutes app-entry-direct.cjs when the production graph never reaches Expo.
// withDesktop also substitutes the app's worker registry for this runtime entry.
require("./runtime-entry.cjs");
const { assertLoader, isSecondaryRuntime, rootComponent } = require("./app-entry-root.cjs");

exports.registerApp = load => {
  assertLoader(load);
  if (isSecondaryRuntime()) return;
  // Expo initializes before the application's modules evaluate.
  const { registerRootComponent } = require("expo");
  registerRootComponent(rootComponent(load()));
};
