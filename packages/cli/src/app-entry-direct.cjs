// @legendapp/spark/app-entry for macOS production graphs that never reach Expo:
// React Native's AppRegistry registers the host's "main" component directly.
require("./runtime-entry.cjs");
const { assertLoader, isSecondaryRuntime, rootComponent } = require("./app-entry-root.cjs");

exports.registerApp = load => {
  assertLoader(load);
  if (isSecondaryRuntime()) return;
  const component = rootComponent(load());
  require("react-native").AppRegistry.registerComponent("main", () => component);
};
