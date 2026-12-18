// Chooses the registration behind @legendapp/spark/app-entry for macOS
// (docs/runtimes.md#app-entry). The discovery bundle resolves the managed entry to
// its direct form, so only the application's own imports can make Expo reachable.
const fs = require("node:fs");
const path = require("node:path");

const entries = { expo: path.join(__dirname, "app-entry.cjs"), direct: path.join(__dirname, "app-entry-direct.cjs") };
const modes = [undefined, "auto", true, false];

function expoPackage(file) {
  // Expo is always an installed package; app and workspace sources are never Expo,
  // whatever their package name, and Spark's redirect shims live outside Expo packages.
  const marker = `${path.sep}node_modules${path.sep}`;
  const at = file.lastIndexOf(marker);
  if (at < 0) return undefined;
  const [scope, name] = file.slice(at + marker.length).split(path.sep);
  const id = scope.startsWith("@") ? `${scope}/${name}` : scope;
  return id === "expo" || id.startsWith("expo-") || id.startsWith("@expo/") ? id : undefined;
}

// Metro's graph holds only modules reachable from its entry and lazy imports.
// Polyfills and the serializer's pre-modules (Expo's injected require runtime,
// stream polyfills and "run before main" winter runtime) are separate inputs and
// are deliberately not traversed: they are present even when the app never imports Expo.
function analyzeEntryGraph(entryPoint, graph, root) {
  const display = file => path.relative(root, file).split(path.sep).join("/");
  if (!graph?.dependencies?.has(entryPoint)) return { captured: false };
  const parents = new Map([[entryPoint, null]]);
  const queue = [entryPoint];
  const found = new Map();
  for (let index = 0; index < queue.length; index++) {
    const file = queue[index];
    const name = expoPackage(file);
    if (name) {
      if (!found.has(name)) found.set(name, file);
      continue;
    }
    for (const dependency of graph.dependencies.get(file)?.dependencies?.values() ?? []) {
      const target = dependency.absolutePath;
      if (typeof target !== "string" || parents.has(target)) continue;
      // Metro rewrites import() to use this helper. It does not initialize Expo.
      if (target.endsWith(path.sep + path.join("node_modules", "expo", "internal", "async-require-module.js"))) continue;
      // Ignore only the managed entry's prelude edge, never the app's own Expo imports.
      if (file === entries.direct && target.endsWith(path.sep + path.join("node_modules", "expo", "src", "winter", "index.ts"))) continue;
      parents.set(target, file);
      queue.push(target);
    }
  }
  const chain = file => {
    const result = [];
    for (let at = file; at; at = parents.get(at)) result.unshift(display(at));
    return result;
  };
  return {
    captured: true,
    entry: display(entryPoint),
    managed: parents.has(entries.direct) || parents.has(entries.expo),
    expo: [...found].map(([name, file]) => ({ package: name, chain: chain(file) })),
  };
}

function selectAppEntry(expoModules, analysis) {
  if (!modes.includes(expoModules)) throw new Error('macos.expoModules must be "auto", true or false');
  const mode = expoModules ?? "auto";
  const captured = analysis?.captured === true;
  const managed = captured && analysis.managed === true;
  const expo = captured ? analysis.expo : [];
  const result = (entry, reason) => ({ entry, expoModules: mode, managed, reason, expo });
  if (mode === true) return result("expo", "macos.expoModules is true");
  if (!captured) {
    if (mode === false) throw new Error('macos.expoModules is false, but the production graph was not captured. Use withDesktop with the Expo Metro serializer or set macos.expoModules to "auto".');
    return result("expo", "the production graph was not captured; Expo registration is kept");
  }
  if (!expo.length) return result("direct", mode === false ? "macos.expoModules is false and no Expo package is reachable" : "no Expo package is reachable from the app entry");
  if (mode === "auto") return result("expo", `${expo[0].package} is reachable: ${expo[0].chain.join(" -> ")}`);
  throw new Error([
    `macos.expoModules is false, but the production JavaScript reaches ${expo.length === 1 ? "an Expo package" : `${expo.length} Expo packages`}:`,
    ...expo.map(({ package: name, chain }) => `  ${name}: ${chain.join(" -> ")}`),
    `Fix: ${managed ? "remove those imports" : 'register the app with require("@legendapp/spark/app-entry").registerApp(() => require("./App").default) instead of Expo\'s registerRootComponent and remove any other Expo imports'}, or set macos.expoModules to "auto" (the default) or true in desktop.config.json.`,
  ].join("\n"));
}

// Development has no graph: keep Expo's registration unless the app opted out.
function configuredExpoModules(root) {
  const file = path.join(root, "desktop.config.json");
  if (!fs.existsSync(file)) return undefined;
  return JSON.parse(fs.readFileSync(file, "utf8")).macos?.expoModules;
}

function appEntryPlan(root, env = process.env) {
  if (env.SPARK_RUNTIME_DISCOVERY === "1" || env.SPARK_APP_ENTRY_GRAPH) return "direct";
  if (env.SPARK_RUNTIME_SOURCES) {
    const { appEntry } = JSON.parse(fs.readFileSync(env.SPARK_RUNTIME_SOURCES, "utf8"));
    if (appEntry) return appEntry;
  }
  return configuredExpoModules(root) === false ? "direct" : "expo";
}

module.exports = { entries, analyzeEntryGraph, selectAppEntry, appEntryPlan };
