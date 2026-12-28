const { withUniwindConfig } = require("uniwind/metro");
const { metroConfig } = require("@legendapp/spark/metro");

const path = require("node:path");
const fs = require("node:fs");
const config = metroConfig(__dirname);
const sidecar = path.resolve(__dirname, "../sidecar");
if (fs.existsSync(path.join(sidecar, "client.ts"))) config.watchFolders = [...(config.watchFolders ?? []), sidecar];

// Windows leaves these libraries out. Some don't even bundle there, so their screens load a module that says so.
const { expoByPlatform } = JSON.parse(fs.readFileSync(path.join(__dirname, "desktop.config.json"), "utf8"));
const withoutWindows = expoByPlatform?.windows?.autolinking?.exclude ?? [];
const resolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, name, platform) =>
  platform === "windows" && context.originModulePath.startsWith(path.join(__dirname, "screens")) && withoutWindows.some(library => name === library || name.startsWith(`${library}/`))
    ? { type: "sourceFile", filePath: path.join(__dirname, "shell/no-windows-build.ts") }
    : resolveRequest(context, name, platform);

module.exports = withUniwindConfig(config, {
  cssEntryFile: "./global.css",
  dtsFile: "./uniwind-types.d.ts",
});
