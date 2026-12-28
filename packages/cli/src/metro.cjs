const fs = require("node:fs");
const path = require("node:path");
const { gate } = require("./metro-gate.cjs");
const { entries, analyzeEntryGraph, appEntryPlan } = require("./app-entry-selection.cjs");
const ENTRY = "@legendapp/spark/runtime-entry";
const APP_ENTRY = "@legendapp/spark/app-entry";
const REACT_NATIVE_WINDOWS = "@legendapp/spark/react-native-windows/";

// Production discovery omits the registry: otherwise scanning an unused task
// would itself make that task (and all its native dependencies) reachable.
function runtimePlan(root, env = process.env) {
  if (env.SPARK_RUNTIME_DISCOVERY === "1") return { enabled: false, roots: [] };
  if (env.SPARK_RUNTIME_SOURCES) {
    const sources = JSON.parse(fs.readFileSync(env.SPARK_RUNTIME_SOURCES, "utf8"));
    return { enabled: sources.enabled, roots: sources.roots, production: true, excludeWorklets: sources.excludeWorklets === true };
  }
  return { enabled: true, roots: fs.readdirSync(root, { withFileTypes: true })
    .filter(e => e.isFile() && /\.[jt]sx?$/.test(e.name) && !/^(metro|babel|react-native)\.config\./.test(e.name))
    .map(e => e.name).concat(["src"]) };
}
// Resolves the managed entry on every desktop path, including runtimes: false.
function withAppEntry(config, root, excludeWorklets) {
  const macOS = entries[appEntryPlan(root)];
  const resolveRequest = config.resolver?.resolveRequest;
  config = { ...config, resolver: { ...config.resolver, resolveRequest(context, name, platform) {
    if (name === APP_ENTRY) return { type: "sourceFile", filePath: platform === "macos" ? macOS : entries.expo };
    // Nitro 0.37 probes for Worklets even in apps that never use them. Leave
    // all actual Worklets imports visible to the production native check.
    if (excludeWorklets && platform === "macos" && name === "./worklets/installWorkletsSupport" &&
        /\/node_modules\/react-native-nitro-modules\/(?:src\/index\.ts|lib\/(?:commonjs|module)\/index\.js)$/.test(context.originModulePath)) {
      return { type: "sourceFile", filePath: path.join(__dirname, "no-worklets.cjs") };
    }
    return resolveRequest ? resolveRequest(context, name, platform) : context.resolveRequest(context, name, platform);
  } } };
  const graphFile = process.env.SPARK_APP_ENTRY_GRAPH;
  const serialize = config.serializer?.customSerializer;
  // spark build's discovery bundle records the module graph through Expo's serializer.
  // Without one the graph stays uncaptured and selection falls back conservatively.
  if (!graphFile || !serialize) return config;
  return { ...config, serializer: { ...config.serializer, customSerializer(entryPoint, preModules, graph, serializerOptions) {
    fs.mkdirSync(path.dirname(graphFile), { recursive: true });
    fs.writeFileSync(graphFile, JSON.stringify(analyzeEntryGraph(entryPoint, graph, root)));
    return serialize(entryPoint, preModules, graph, serializerOptions);
  } } };
}
// React Native Windows' own files that Spark puts others in place of. Each of those says what it fixes.
function windowsReplacements() {
  const shell = path.join(path.dirname(require.resolve("@legendapp/spark-windows-shell/package.json")), "src/react-native");
  return new Map([
    ["TurboModule/TurboModuleRegistry.js", path.join(__dirname, "windows-turbo-modules.cjs")],
    ["Text/Text.windows.js", path.join(shell, "Text.tsx")],
    ["Components/Pressable/Pressable.windows.js", path.join(shell, "Pressable.tsx")],
    ["Components/ScrollView/ScrollView.windows.js", path.join(shell, "ScrollView.tsx")],
    ["Components/TextInput/TextInput.windows.js", path.join(shell, "TextInput.tsx")],
    ["Components/TextInput/WindowsTextInputNativeComponent.js", path.join(shell, "TextInputView.tsx")],
  ]);
}
function withWindowsReplacements(config, root) {
  const resolveRequest = config.resolver?.resolveRequest;
  let replacements;
  return { ...config, resolver: { ...config.resolver, resolveRequest(context, name, platform) {
    const resolve = (context, name) => resolveRequest ? resolveRequest(context, name, platform) : context.resolveRequest(context, name, platform);
    // The replacements reach the originals by this name. The app has React Native Windows, and Spark's own folder may not see it.
    if (name.startsWith(REACT_NATIVE_WINDOWS)) return resolve({ ...context, originModulePath: path.join(root, "package.json") }, name.slice("@legendapp/spark/".length));
    const resolved = resolve(context, name);
    const original = platform === "windows" && /[\\/]react-native-windows[\\/]Libraries[\\/](.+)$/.exec(resolved?.filePath)?.[1].replaceAll("\\", "/");
    const filePath = original && (replacements ??= windowsReplacements()).get(original);
    return filePath ? { type: "sourceFile", filePath } : resolved;
  } } };
}
function withDesktop(config, options = {}) {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Expected desktop Metro options");
  for (const [key, value] of Object.entries(options)) {
    if (!["runtimes", "watch"].includes(key)) throw new Error(`Unknown desktop Metro option: ${key}`);
    if (value !== undefined && typeof value !== "boolean") throw new Error(`${key} must be boolean`);
  }
  // Expo 54 sets the react-native export condition only for iOS/Android.
  // Desktop must also select native package exports (e.g. Uniwind's runtime).
  const conditions = { ...config.resolver?.unstable_conditionsByPlatform };
  for (const platform of ["macos", "windows"]) {
    conditions[platform] = [...new Set([...(conditions[platform] || []), "react-native"])];
  }
  config = { ...config, resolver: { ...config.resolver, unstable_conditionsByPlatform: conditions,
    // spark dev found Watchman unresponsive; crawl and watch with Node instead.
    ...(process.env.SPARK_METRO_NO_WATCHMAN === "1" ? { useWatchman: false } : {}) } };
  const root = path.resolve(config.projectRoot || process.cwd());
  config = withWindowsReplacements(require("@legendapp/spark-expo-compat/metro.cjs").withExpoCompat(config), root);
  // Keep the configured workspace root so lazy imports outside the app have
  // valid URLs. Only the prebuilt host's fixed entry URLs are app-relative.
  const serverRoot = path.resolve(config.server?.unstable_serverRoot || root);
  const entryPrefix = path.relative(serverRoot, root).split(path.sep).map(encodeURIComponent).join("/");
  if (entryPrefix && (entryPrefix === ".." || entryPrefix.startsWith("../"))) {
    throw new Error("Metro's server root must contain the Spark project");
  }
  const rewrite = config.server?.rewriteRequestUrl;
  config = { ...config, server: { ...config.server, unstable_serverRoot: serverRoot,
    rewriteRequestUrl(value) {
      const url = new URL(value, "http://localhost");
      const platform = url.searchParams.get("platform");
      if (entryPrefix && (!platform || ["macos", "windows"].includes(platform)) &&
          /^\/(index|\.threaded-runtime\/entry)\.(bundle|map|delta)$/.test(url.pathname)) {
        url.pathname = `/${entryPrefix}${url.pathname}`;
        value = value.startsWith("/") ? `${url.pathname}${url.search}${url.hash}` : url.href;
      }
      return rewrite ? rewrite(value) : value;
    },
  } };
  const productionPlan = process.env.SPARK_RUNTIME_SOURCES ? runtimePlan(root) : undefined;
  config = withAppEntry(config, root, productionPlan?.excludeWorklets || process.env.SPARK_PROBE_WORKLETS === "1");
  let core;
  try { core = require.resolve("@react-native-runtimes/core/metro", { paths: [root] }); } catch {}
  if (!core || options.runtimes === false) {
    const enhance = config.server?.enhanceMiddleware;
    return { ...config, server: { ...config.server, enhanceMiddleware(middleware, server) {
      return gate(root, enhance ? enhance(middleware, server) : middleware);
    } } };
  }
  const { withThreadedRuntime, generateThreadedRuntimeEntry } = require(core);
  const plan = productionPlan ?? runtimePlan(root);
  const generatedEntry = path.join(root, ".threaded-runtime/entry.js");
  if (plan.enabled) {
    config = withThreadedRuntime(config, { roots: plan.roots, watch: plan.production ? false : options.watch });
    // Production roots come from Metro's resolved graph, including worker files
    // shipped by dependencies. Do not register unrelated index.<name>.ts files.
    if (plan.production) generateThreadedRuntimeEntry({ projectRoot: root, generatedEntry, roots: plan.roots, runtimeEntries: [] });
  } else {
    config = { ...config, transformer: { ...config.transformer,
      babelTransformerPath: path.join(path.dirname(core), "metro-transformer.js") } };
  }
  const resolveRequest = config.resolver?.resolveRequest;
  const enhanceMiddleware = config.server?.enhanceMiddleware;
  return { ...config,
    resolver: { ...config.resolver, resolveRequest(context, name, platform) {
      if (name === ENTRY || name === "@legendapp/spark-cli/src/runtime-entry.cjs" ||
          (name === "./runtime-entry.cjs" && [entries.expo, entries.direct].includes(context.originModulePath))) return { type: "sourceFile", filePath: plan.enabled ? generatedEntry : path.join(__dirname, "runtime-entry.cjs") };
      return resolveRequest ? resolveRequest(context, name, platform) : context.resolveRequest(context, name, platform);
    } },
    server: { ...config.server, enhanceMiddleware(middleware, server) {
      return gate(root, enhanceMiddleware ? enhanceMiddleware(middleware, server) : middleware);
    } },
  };
}
module.exports = { withDesktop, runtimePlan };
