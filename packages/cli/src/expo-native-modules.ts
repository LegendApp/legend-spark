// Release builds whose entry registers with React Native directly can omit Expo's native
// modules (docs/runtimes.md#expo-native-modules). Anything that may still need them keeps them.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Package } from "./project.ts";

export type ExpoNativePlan = { omitted: string[]; reason: string };

export const keepExpoNative: ExpoNativePlan = { omitted: [], reason: "Expo native modules are kept" };

// Pods that only use_expo_modules! provides, beside those named by the Expo packages' podspecs.
const expoPods = ["Expo", "ExpoModulesCore", "ExpoModulesJSI"];

function podspecs(root: string) {
  return ["", "ios", "apple", "macos"].flatMap(directory => {
    const at = path.join(root, directory);
    return existsSync(at) ? readdirSync(at).filter(name => name.endsWith(".podspec")).map(name => path.join(at, name)) : [];
  });
}

export function requiredPod(pkg: Package, pods: Set<string>) {
  for (const spec of podspecs(pkg.root)) {
    const contents = readFileSync(spec, "utf8");
    // ExpoModulesCore adds its optional integration only if the Podfile already links Worklets.
    const dependencies = pkg.name === "expo-modules-core"
      ? contents.replace(/^\s*if shouldEnableWorkletsIntegration\s*\n\s*s\.dependency ['"]RNWorklets['"]\s*\n\s*end\b/m, "")
      : contents;
    const pod = [...dependencies.matchAll(/\.dependency\s*\(?\s*["']([^"'/]+)/g)].map(match => match[1]!).find(name => pods.has(name));
    if (pod) return `${pkg.name} (${path.basename(spec)}) depends on the ${pod} pod`;
  }
}

/** Whether Expo's autolinking links the package on Apple platforms. Without platforms, assume it does. */
export function isExpoNativeModule(pkg: Package) {
  const file = path.join(pkg.root, "expo-module.config.json");
  if (!existsSync(file)) return false;
  const platforms = JSON.parse(readFileSync(file, "utf8")).platforms;
  return !Array.isArray(platforms) || platforms.some((platform: string) => ["apple", "ios", "macos"].includes(platform));
}

export function expoNativePlan({ mode, appEntry, included, include, customize }: {
  mode: string;
  appEntry?: { entry: string; expoModules: unknown; managed: boolean };
  customize?: boolean;
  included: Package[];
  include: string[];
}): ExpoNativePlan {
  const keep = (reason: string) => ({ omitted: [], reason });
  if (mode !== "release") return keepExpoNative;
  if (!appEntry) return keepExpoNative;
  if (appEntry.expoModules === true) return keep("macos.expoModules is true");
  if (appEntry.entry !== "direct") return keep("the app uses Expo registration");
  if (!appEntry.managed) return keep("the app uses a custom entry");
  if (customize) return keep("customizable apps may import additional Expo modules");
  const expo = included.filter(isExpoNativeModule);
  if (!expo.length) return keep("no Expo native module is installed");
  const names = new Set(expo.map(pkg => pkg.name));
  const custom = expo.find(pkg => !/^(expo$|expo-|@expo\/)/.test(pkg.name));
  if (custom) return keep(`${custom.name} declares a custom Expo module`);
  const explicit = include.find(name => names.has(name));
  if (explicit) return keep(`${explicit} is an explicit native include`);
  const pods = new Set([...expoPods, ...expo.flatMap(pkg => podspecs(pkg.root).map(file => path.basename(file, ".podspec")))]);
  for (const pkg of included.filter(pkg => !names.has(pkg.name))) {
    const json = pkg.json;
    // The same requirements as the native selection, which retains these packages for an included one.
    const required = [
      ...(json.spark?.requires ?? []),
      ...Object.keys(json.dependencies ?? {}),
      ...Object.keys(json.peerDependencies ?? {}).filter(name => !json.peerDependenciesMeta?.[name]?.optional),
    ].find(name => names.has(name));
    if (required) return keep(`${pkg.name} requires ${required}`);
    const dependency = requiredPod(pkg, pods);
    if (dependency) return keep(dependency);
  }
  return {
    omitted: [...names].sort(),
    reason: "the managed entry registers directly and no retained package requires Expo",
  };
}
