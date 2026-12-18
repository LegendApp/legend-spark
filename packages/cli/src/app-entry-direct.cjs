// @legendapp/spark/app-entry for macOS production graphs that never reach Expo:
// React Native's AppRegistry registers the host's "main" component directly.
require("./runtime-entry.cjs");
const { assertLoader, isSecondaryRuntime, rootComponent } = require("./app-entry-root.cjs");

exports.registerApp = load => {
  assertLoader(load);
  if (isSecondaryRuntime()) return;
  // Metro runs this prelude only if it is in the graph. Preserve the globals
  // (TextDecoder, URL, etc.) the Expo entry supplied before loading the app.
  require("expo/src/winter");
  const component = rootComponent(load());
  require("react-native").AppRegistry.registerComponent("main", () => component);
};
