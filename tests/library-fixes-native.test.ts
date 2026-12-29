import { afterEach, beforeEach, expect, test } from "vitest";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { layerPatches } from "../packages/config-plugin/native-patches.cjs";
import { libraryFixes } from "../packages/config-plugin/patch-registry.cjs";
import { runOk } from "./subprocess.ts";

const repository = path.resolve(import.meta.dirname, "..");
const fixes = libraryFixes(path.join(repository, "packages/desktop/package.json"));
const fixtures = path.join(import.meta.dirname, "library-fixes"), macOS = path.join(repository, "node_modules/react-native-macos");
let directory: string;
beforeEach(() => { directory = realpathSync(mkdtempSync(path.join(os.tmpdir(), "spark-library-fixes-native-"))); });
afterEach(() => { rmSync(directory, { recursive: true, force: true }); });

// The installed file with Spark's fix, whether or not this checkout has it applied.
function fixed(name: string, version: string, file: string) {
  const patches = fixes[name]![version]!.split(/^(?=diff --git )/m), text = patches.find(patch => patch.startsWith(`diff --git a/${file} `))!;
  const root = path.join(directory, name), target = path.join(root, file);
  mkdirSync(path.dirname(target), { recursive: true });
  cpSync(path.join(repository, "node_modules", name, file), target);
  layerPatches(root, name, [{ text, apply: true, error: relative => `Cannot fix ${name}/${relative}` }]);
  return target;
}
const functions = (source: string, ...starts: string[]) => starts.map(start => {
  const from = source.indexOf(`\n${start}`) + 1;
  if (!from) throw new Error(`Missing ${start}`);
  return source.slice(from, source.indexOf("\n}\n", from) + 3);
}).join("\n");
const run = async (input: string, args: string[]) => {
  const output = path.join(directory, "test");
  await runOk("clang++", ["-std=c++20", `-I${directory}`, path.join(fixtures, input), ...args, "-o", output]);
  return runOk(output, [], { timeout: 20000 });
};
const mac = test.skipIf(process.platform !== "darwin");

mac("a macOS view with a shadow and hidden overflow mounts its children in order", async () => {
  const source = readFileSync(fixed("react-native-macos", "0.83.2", "React/Fabric/Mounting/ComponentViews/View/RCTViewComponentView.mm"), "utf8");
  writeFileSync(path.join(directory, "CurrentContainerView.inc"), functions(source, "- (RCTUIView *)currentContainerView"));
  const flags = ["-fobjc-arc", "-Wno-deprecated-declarations", "-Wno-incompatible-pointer-types", `-I${macOS}/ReactApple/Libraries`, `-I${macOS}/ReactApple/Libraries/RCTUIKit`];
  const view = path.join(directory, "view.o");
  await runOk("clang", [...flags, "-c", path.join(macOS, "ReactApple/Libraries/RCTUIKit/RCTUIView.m"), "-o", view]);
  expect(await run("clipped-container.native.mm", [...flags, view, "-framework", "AppKit", "-framework", "QuartzCore"])).toContain("Clipped container passed");
}, 60000);

mac("layout events survive commits that another thread overtakes", async () => {
  const source = readFileSync(fixed("react-native-macos", "0.83.2", "ReactCommon/react/renderer/mounting/ShadowTree.cpp"), "utf8");
  writeFileSync(path.join(directory, "Commit.inc"), functions(source, "static void collectLaidOutNodes(", "CommitStatus ShadowTree::commit("));
  expect(await run("layout-events.native.cpp", [])).toContain("Layout events passed");
}, 60000);

mac("the list adapter paces only its own subclass and restores coalescing", async () => {
  const patch = fixes["@legendapp/list-synchronous-scroll"]!["0.2.3"]!;
  const source = patch.split("\n").filter(line => /^[ +]/.test(line)).map(line => line.slice(1)).join("\n");
  writeFileSync(path.join(directory, "Monitor.inc"), functions(source, "bool endsGesture(", "Class listScrollClass(", "void startWheelMonitor("));
  writeFileSync(path.join(directory, "Wheel.inc"), functions(source, "- (void)armWheelDeadline {", "- (void)flushWheels {",
    "- (void)stopPacing {", "- (void)cancelCoast {", "- (void)windowResigned:", "- (NSEvent *)paceWheel:(NSEvent *)event {"));
  expect(await run("scroll-pacing.native.mm", ["-fobjc-arc", "-framework", "AppKit"])).toContain("Wheel pacing passed");
}, 60000);

mac("the Worklets frame link drops frames the main thread missed and never outlives its queue", async () => {
  // The whole class is new in the fix.
  const added = fixes["react-native-worklets"]!["0.12.2"]!.split("\n").filter(line => line.startsWith("+")).map(line => line.slice(1)).join("\n");
  writeFileSync(path.join(directory, "FrameLink.inc"), added.slice(added.indexOf("@interface WorkletsFrameLink"), added.indexOf("#else // TARGET_OS_OSX")));
  expect(await run("frame-link.native.mm", ["-fobjc-arc", "-Wno-deprecated-declarations", "-framework", "Foundation", "-framework", "CoreVideo", "-framework", "CoreGraphics"])).toMatch(/Frame link (?:passed|skipped)/);
}, 60000);

mac("the selection of rendered Markdown outlives its menu, so Command-C copies it", async () => {
  const name = "react-native-enriched-markdown", source = fixed(name, "1.2.0", "ios/views/ENRMContextMenuTextView+macOS.m");
  // The view needs only an NSTextView in place of React Native's.
  writeFileSync(path.join(directory, "ENRMUIKit.h"), "#import <AppKit/AppKit.h>\n#define ENRMPlatformTextView NSTextView\n");
  expect(await run("markdown-menu.native.mm", ["-x", "objective-c++", source, "-fobjc-arc", `-I${repository}/node_modules/${name}/ios/views`, "-framework", "AppKit"])).toContain("Markdown menu passed");
}, 60000);

test("React DevTools lets go of views that React unmounted", async () => {
  const backend = fixed("react-devtools-core", "6.1.5", "dist/backend.js");
  expect(await runOk("node", ["--expose-gc", path.join(fixtures, "devtools-host-map.cjs"), backend])).toContain("unreachable cycles pass");
}, 30000);

mac("AppKit receives clipping changes and only hidden apps use background timers", async () => {
  const name = "react-native-macos", version = "0.83.2";
  const timing = readFileSync(fixed(name, version, "React/CoreModules/RCTTiming.mm"), "utf8");
  writeFileSync(path.join(directory, "Timing.inc"), functions(timing,
    "- (void)setup", "- (void)appDidMoveToBackground", "- (void)appDidMoveToForeground", "- (void)invalidate"));
  const ui = "ReactApple/Libraries/RCTUIKit";
  const view = fixed(name, version, ui + "/RCTUIView.m");
  expect(await run("macos-runtime.native.mm", ["-x", "objective-c++", view, "-fobjc-arc", "-DTARGET_OS_OSX=1",
    "-Wno-deprecated-declarations", `-I${macOS}/${ui}`, "-framework", "AppKit", "-framework", "QuartzCore"]))
    .toContain("Clipping and timing passed");
}, 60000);
