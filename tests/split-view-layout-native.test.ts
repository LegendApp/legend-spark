import { expect, test } from "vitest";
import { runOk } from "./subprocess.ts";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

test.skipIf(process.platform !== "darwin")("native split views preserve divider ownership and final pane metrics", async () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "spark-split-view-test-"));
  try {
    const root = path.resolve(import.meta.dirname, "..");
    const source = readFileSync(path.join(root, "packages/ui/macos/appkit-split-view/RNSidebarSplitViewComponent.mm"), "utf8");
    const method = (name: string) => {
      const start = source.indexOf(name);
      if (start < 0) throw new Error(`Missing split-view method: ${name}`);
      return source.slice(start, source.indexOf("\n}\n", start) + 3);
    };
    const classes = source.slice(source.indexOf("@interface RNSidebarSplitViewNativeSplitView"), source.indexOf("static char RNSidebarSplitViewStartupKey;"));
    const methods = ["static void detachReactSubview", "- (void)mountChildComponentView:", "- (void)unmountChildComponentView:", "- (CGPoint)splitViewOriginOfPane:", "- (void)syncReactSubview:", "- (void)layoutContentGlass", "- (void)splitViewDidResize", "- (void)syncReactSubviewFrames", "- (void)updateSplitItemSizing", "- (void)updateListItem", "- (void)updateInspectorItem", "- (CGFloat)inspectorReserveWidth", "- (CGFloat)preferredInspectorWidthForBounds:", "- (void)adoptNativeInspectorCollapsed", "- (CGRect)inspectorPaneBounds", "- (void)updateItemLayoutDirection", "- (CGFloat)listReserveWidth", "- (CGFloat)preferredSidebarWidthForBounds:", "- (CGFloat)preferredListWidthForBounds:", "- (void)updateSidebarCollapsed", "- (void)adoptNativeSidebarCollapsed", "- (CGRect)sidebarPaneBounds", "- (CGRect)currentLayoutBounds", "- (void)applyDividerPositionForBounds:", "- (void)layoutSplitView", "- (void)setPane:", "- (BOOL)applyEstimatedSplitViewLayoutForBounds:", "- (void)publishSplitViewLayoutAllowEstimatedReady:"];
    const input = path.join(directory, "test.mm"), output = path.join(directory, "test");
    const fixture = readFileSync(path.join(root, "tests/split-view-layout.native.mm"), "utf8");
    writeFileSync(input, fixture.replace("// ACTUAL_CLASSES", classes).replace("// ACTUAL_METHODS", methods.map(method).join("\n")));
    await runOk("clang++", ["-fobjc-arc", "-fblocks", "-std=c++20", "-framework", "AppKit", "-framework", "QuartzCore", input, "-o", output]);
    for (const scenario of ["anchor", "metrics", "events", "clamp", "resize", "ownership", "toggle", "mount"]) {
      expect(await runOk(output, [scenario], { timeout: 15000 })).toContain("Native split-view probe passed");
    }
  } finally { rmSync(directory, { recursive: true, force: true }); }
}, 30000);
