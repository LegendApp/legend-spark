// Shared by both @legendapp/spark/app-entry registrations (docs/runtimes.md#app-entry).
// Secondary runtimes evaluate the same bundle and must not import the application.
exports.isSecondaryRuntime = () => !!globalThis.__THREADED_RUNTIME_ENV__;

exports.assertLoader = load => {
  if (typeof load !== "function") throw new TypeError('registerApp expects a function that returns the root component, such as () => require("./App").default');
};

exports.rootComponent = component => {
  if (typeof component === "function" || (typeof component === "object" && component !== null)) return component;
  throw new TypeError(`registerApp's function returned ${component === null ? "null" : typeof component}; return the root component, such as require("./App").default`);
};
