// Metro puts this in place of React Native Windows' TurboModuleRegistry, which every native module comes from. When a
// method fails, React Native Windows makes an Error but rejects with the plain object it was made from, so apps would show
// "[object Object]" and find no stack.
const registry = require("@legendapp/spark/react-native-windows/Libraries/TurboModule/TurboModuleRegistry");
const prepared = new WeakSet();

// What React Native makes of a rejection on every other platform.
function fail(data) {
  throw data && typeof data === "object" && !(data instanceof Error) ? Object.assign(new Error(data.message), data) : data;
}

// Each module is an empty object whose prototype looks the methods up. The object stays the same, because native code
// recognizes a module by it. A method is made at its first use and kept; Windows makes a new function for every read.
function prepare(module) {
  if (!module || prepared.has(module)) return module;
  prepared.add(module);
  const native = Object.getPrototypeOf(module);
  for (const name of Object.keys(native)) {
    if (Object.prototype.hasOwnProperty.call(module, name)) continue;
    const keep = value => { Object.defineProperty(module, name, { configurable: true, enumerable: true, value, writable: true }); };
    Object.defineProperty(module, name, {
      configurable: true, enumerable: true, set: keep,
      get() {
        const value = native[name];
        if (typeof value !== "function") return value;
        const method = function () {
          const result = value.apply(module, arguments);
          return result instanceof Promise ? result.catch(fail) : result;
        };
        keep(method);
        return method;
      },
    });
  }
  return module;
}

exports.get = name => prepare(registry.get(name));
exports.getEnforcing = name => prepare(registry.getEnforcing(name));
