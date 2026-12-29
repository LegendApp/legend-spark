import { writePackageConfig } from "../packages/cli/src/package-manager-config.ts";
import { applyOverrides, localArchive, managerCommand, packageManager } from "../packages/cli/src/package-manager.ts";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { run, binary } from "../packages/cli/src/commands.ts";
import { create } from "../packages/cli/src/create.ts";
import { nodeCommand } from "../packages/cli/src/process.ts";
import { prepareWindows } from "../packages/cli/src/windows.ts";
import { readJson, writeJson } from "../packages/cli/src/project.ts";

// Packed, minimal consumers prove platform selection independently of the kitchen sink.
const framework = path.resolve(import.meta.dirname, "..");
const root = path.resolve(process.argv[2] ?? ".spark/api-platforms");
if (existsSync(path.join(root, "package.json")) && !existsSync(path.join(root, ".spark-api-probe"))) throw new Error("Choose an empty directory for the API platform probe");
await run(framework, [process.execPath, "scripts/pack.ts"]);
const manifest = readJson(path.join(framework, "artifacts/packages/manifest.json"));
const packages = ["@legendapp/spark-clipboard", "@legendapp/spark-secure-storage", "@legendapp/spark-desktop-links", "@legendapp/spark-desktop-app", "@legendapp/spark-ui"];
const archives = { "@legendapp/spark": localArchive(path.join(framework, "artifacts/packages", manifest["@legendapp/spark"])) };
mkdirSync(root, { recursive: true }); writeFileSync(path.join(root, ".spark-api-probe"), "managed\n");
writeJson(path.join(root, "package.json"), {
  name: "spark-api-platform-probe", private: true, version: "1.0.0", main: "index.ts",
  dependencies: { ...archives, "@expo/ui": "55.0.17", expo: "55.0.32", "expo-clipboard": "55.0.17", "expo-secure-store": "55.0.18", "expo-linking": "55.0.17", "expo-symbols": "55.0.9", "expo-glass-effect": "55.0.11", react: "19.2.0", "react-native": "0.83.10", "react-dom": "19.2.0", "react-native-web": "0.21.0" },
  overrides: { ...archives, expo: "55.0.32", "expo-constants": "55.0.17", "expo-modules-core": "55.0.27" },
});
writeJson(path.join(root, "app.json"), { expo: { name: "API Platform Probe", slug: "spark-api-probe", platforms: ["ios", "android", "web"] } });
writeFileSync(path.join(root, "metro.config.js"), 'const {getDefaultConfig} = require("expo/metro-config"); module.exports = getDefaultConfig(__dirname);\n');
writeFileSync(path.join(root, "index.ts"), 'import * as clipboard from "@legendapp/spark/clipboard";\nimport * as secureStore from "@legendapp/spark/secure-storage";\nimport * as linking from "@legendapp/spark/links";\nimport { Button } from "@legendapp/spark/ui";\nimport "./desktop";\n(globalThis as any).__API_PROBE__ = {clipboard, secureStore, linking, Button};\n');
// Desktop APIs that iOS serves without a native module. expo-document-picker and expo-sharing stay uninstalled: they are optional.
const iosEntries = {
  app: "desktop-app/src/native-app.ios.ts", "app/documents": "documents/src/requests.ios.ts", "context-menu": "context-menu/src/NativeContextMenu.ios.ts",
  dialogs: "file-dialog/src/NativeFileDialog.ios.ts", files: "file-system/src/index.ios.ts", fff: "fff/src/index.ios.ts", ios: "desktop-app/src/ios/sandbox.ios.ts",
  processes: "processes/src/index.ios.ts", system: "system/src/NativeDesktopSystem.ios.ts", "ui/glass": "ui/src/glass-effect-view/index.ios.tsx",
  "ui/search": "ui/src/text-input-search/index.ios.tsx", "ui/symbol": "ui/src/sf-symbol/index.ios.tsx",
};
writeFileSync(path.join(root, "desktop.ts"), "export {};\n");
writeFileSync(path.join(root, "desktop.ios.ts"), `${Object.keys(iosEntries).map((entry, index) => `import * as entry${index} from "@legendapp/spark/${entry}";`).join("\n")}\n(globalThis as any).__API_PROBE_IOS__ = [${Object.keys(iosEntries).map((_, index) => `entry${index}`)}];\n`);
// The Windows version of each file that has one. Those in `wrapped` build on the shared version, and the others replace it.
const windowsEntries = {
  app: ["desktop-app/src/index.windows.ts"], "context-menu": ["context-menu/src/NativeContextMenu.windows.ts"],
  dialogs: ["message-dialog/src/NativeDesktopMessageDialog.windows.ts", "message-dialog/src/dialogs.windows.tsx"],
  fff: ["fff/src/index.windows.ts"], menus: ["native-menu/src/index.windows.ts", "native-menu/src/published-menus.windows.ts"],
  shortcuts: ["desktop-shortcuts/src/index.windows.ts", "desktop-shortcuts/src/NativeDesktopShortcuts.windows.ts"],
  "shortcuts/commands": ["commands/src/settings.windows.tsx"], "shortcuts/keyboard": ["desktop-shortcuts/src/keyboard-manager/NativeKeyboardManager.windows.ts"],
  ui: ["ui/src/index.windows.tsx"], "ui/glass": ["ui/src/glass-effect-view/index.windows.tsx"], "ui/popover": ["ui/src/popover/index.windows.tsx"],
  "ui/progress": ["ui/src/progress/index.windows.tsx"], "ui/search": ["ui/src/text-input-search/index.windows.tsx"],
  "ui/settings": ["settings-ui/src/options.windows.ts", "settings-ui/src/rows.windows.tsx", "settings-ui/src/window.windows.tsx"],
  "ui/sheet": ["ui/src/sheet/index.windows.tsx"], "ui/sidebar": ["ui/src/sidebar/index.windows.tsx"],
  "ui/split-view": ["ui/src/appkit-split-view/index.windows.tsx", "ui/src/appkit-split-view/SplitView.windows.tsx"],
  "ui/swipe": ["ui/src/swipe-actions/index.windows.tsx"], "ui/symbol": ["ui/src/sf-symbol/index.windows.tsx"], "ui/table": ["ui/src/table/index.windows.tsx"],
  "ui/windows": ["windows-shell/src/public.windows.ts"], windows: ["desktop-windows/src/index.windows.ts", "desktop-windows/src/window-frame.windows.ts", "desktop-windows/src/windows/WindowProvider.windows.tsx"],
  "windows/windows": ["desktop-windows/src/frame.windows.ts"],
};
const wrapped = ["message-dialog/src/NativeDesktopMessageDialog.windows.ts", "desktop-windows/src/windows/WindowProvider.windows.tsx"];
const manager = packageManager(root);
const pkg = readJson(path.join(root, "package.json"));
applyOverrides(pkg, pkg.overrides, manager);
writePackageConfig(root, pkg, manager);
await run(root, managerCommand(manager, ["install"]));
const output = path.join(root, "results"); mkdirSync(output, { recursive: true });
const results = [];
for (const platform of ["ios", "android", "web"]) {
  const sourceMap = path.join(output, `${platform}.map`);
  await run(root, [binary(root, "expo"), "export:embed", "--entry-file", "index.ts", "--platform", platform, "--dev", "true", "--max-workers", "2", "--bundle-output", path.join(output, `${platform}.js`), "--sourcemap-output", sourceMap], { capture: true });
  const sources: string[] = readJson(sourceMap).sources;
  if (platform !== "ios" && sources.some(source => source.includes("NativeDesktop") || (source.includes("desktop-app/src") && !source.includes("desktop-app/src/contracts/")) || source.includes("SparkButtonNativeComponent"))) throw new Error(`${platform} bundle loads desktop native modules`);
  for (const name of ["clipboard", "secure-storage", "desktop-links"]) {
    if (!sources.some(source => source.includes(`@legendapp/spark-${name}/src/index.${platform}.ts`))) throw new Error(`${platform} did not select ${name}'s platform adapter`);
  }
  if (platform === "ios") for (const file of Object.values(iosEntries)) {
    if (!sources.some(source => source.includes(`@legendapp/spark-${file}`))) throw new Error(`iOS did not select ${file}`);
    if (sources.some(source => source.includes(`@legendapp/spark-${file.replace(".ios.", ".")}`))) throw new Error(`iOS loads the desktop module beside ${file}`);
  }
  if (!sources.some(source => source.includes(`@legendapp/spark-ui/src/index.${platform}.tsx`))) throw new Error(`${platform} did not select the UI adapter`);
  const expoUI = sources.filter(source => source.includes("@expo/ui/"));
  if (platform === "web" && expoUI.length) throw new Error("Web UI loaded Expo's native controls");
  if (platform !== "web" && !expoUI.some(source => source.includes(platform === "ios" ? "/swift-ui/Button/" : "/jetpack-compose/Button/"))) throw new Error(`${platform} UI did not load the Expo native button`);
  if (platform === "web" && sources.some(source => source.includes("expo-secure-store/"))) throw new Error("Web secure storage loaded an unavailable native backend");
  results.push({ platform, passed: true, modules: sources.length });
  console.log(`PASS [${platform}] packed adapters bundle without desktop native modules`);
}
// Windows needs React Native Windows and Expo Desktop, which the mobile consumer must do without, so it has its own.
const windowsRoot = path.join(root, "WindowsProbe");
if (!existsSync(path.join(windowsRoot, "package.json"))) await create(windowsRoot, path.join(framework, "artifacts/packages/manifest.json"), "windows");
await run(windowsRoot, managerCommand(packageManager(windowsRoot), [packageManager(windowsRoot) === "npm" ? "install" : "add", "@legendapp/list@3.7.3", "react-native-svg@15.15.3"]));
writeFileSync(path.join(windowsRoot, "App.tsx"), `${Object.keys(windowsEntries).map((entry, index) => `import * as entry${index} from "@legendapp/spark/${entry}";`).join("\n")}\n(globalThis as any).__API_PROBE_WINDOWS__ = [${Object.keys(windowsEntries).map((_, index) => `entry${index}`)}];\nexport default function App() { return null; }\n`);
await prepareWindows(windowsRoot, "dev");
{
  const sourceMap = path.join(output, "windows.map");
  await run(windowsRoot, nodeCommand(windowsRoot, "expo", "expo", ["export:embed", "--entry-file", "index.ts", "--platform", "windows", "--dev", "true", "--max-workers", "2", "--bundle-output", path.join(output, "windows.js"), "--sourcemap-output", sourceMap]), { capture: true, env: { SPARK_PLATFORM: "windows" } });
  const sources: string[] = readJson(sourceMap).sources;
  const loaded = (file: string) => sources.some(source => source.endsWith(`@legendapp/spark-${file}`));
  for (const file of Object.values(windowsEntries).flat()) {
    if (!loaded(file)) throw new Error(`Windows did not select ${file}`);
    if (loaded(file.replace(".windows.", ".")) !== wrapped.includes(file)) throw new Error(`Windows loads the wrong version beside ${file}`);
  }
  if (!sources.some(source => source.endsWith("react-native-windows/Libraries/TurboModule/TurboModuleRegistry.js"))) throw new Error("Missing React Native Windows registry");
  for (const name of ["Pressable", "ScrollView", "Text", "TextInput"]) {
    if (!sources.some(source => source.endsWith(`react-native-windows/Libraries/${name === "Text" ? "" : "Components/"}${name}/${name}.windows.js`))) throw new Error(`Missing React Native Windows ${name}`);
  }
  for (const name of ["Pressable", "ScrollView", "Text", "TextInput", "TextInputView"]) {
    if (!loaded(`windows-shell/src/react-native/${name}.ts`)) throw new Error(`Missing Windows fixes for ${name}`);
  }
  results.push({ platform: "windows", passed: true, modules: sources.length });
  console.log("PASS [windows] packed entries select their Windows versions");
}
// Expo Desktop intentionally uses this same Apple discovery command, with its Podfile opt-in flag.
const mobileEnv = { SPARK_DESKTOP_AUTOLINK: "" };
const config = JSON.parse(await run(root, [binary(root, "expo-modules-autolinking"), "react-native-config", "--platform", "ios", "--json"], { capture: true, env: mobileEnv }));
for (const name of packages) if (config.dependencies?.[name]?.platforms?.ios) throw new Error(`${name}'s AppKit pod leaks into mobile autolinking`);
writeJson(path.join(output, "summary.json"), { passed: true, results, mobileAutolinking: true, scope: "Bundling and autolinking only; not native mobile execution" });
console.log(`Platform adapter checks passed: ${output}`);
