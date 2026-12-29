import { expect, test } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { patchExpoComputerName } from "../packages/config-plugin/native-patches.cjs";
import { restoreNativeMetadata } from "../packages/cli/src/native-metadata.ts";

test("template renaming cannot change configured identity or nested document metadata", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "spark-metadata-"));
  try {
    mkdirSync(path.join(root, ".spark"));
    mkdirSync(path.join(root, "macos/LegendHelloWorld"), { recursive: true });
    const file = path.join(root, "macos/LegendHelloWorld/Info.plist");
    writeFileSync(file, JSON.stringify({ SparkProjectIdentifier: "so.legend.legendhelloworld", CFBundleExecutable: "$(EXECUTABLE_NAME)", CFBundleDocumentTypes: [{ CFBundleTypeExtensions: ["legendhelloworld"] }] }));
    await restoreNativeMetadata(root, { extra: { spark: { projectId: "so.legend.helloworld" } }, macos: { infoPlist: { CFBundleDocumentTypes: [{ CFBundleTypeExtensions: ["helloworld"] }] } } }, async (_root, argv) => argv.includes("json") ? readFileSync(argv.at(-1)!, "utf8") : "");
    expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject({ SparkProjectIdentifier: "so.legend.helloworld", CFBundleExecutable: "$(EXECUTABLE_NAME)", CFBundleDocumentTypes: [{ CFBundleTypeExtensions: ["helloworld"] }] });
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("Expo reads the Mac's name and fonts without the network or a stall on the main thread", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "spark-expo-constants-"));
  try {
    const file = path.join(root, "ios/Utilities/ConstantsProvider.swift");
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(path.join(root, "package.json"), JSON.stringify({ version: "55.0.27" }));
    const fonts = `    let (statusBarHeight, deviceName, systemFonts) = performSynchronouslyOnMainActor {
      return (
        getStatusBarHeight(),
        getDeviceName(),
        getSystemFontNames()
      )
    }
`;
    const source = `// Copyright 2025-present 650 Industries. All rights reserved.

internal final class ConstantsProvider: EXConstantsInterface {
  nonisolated(unsafe) static let shared = ConstantsProvider()

  func constants() -> [AnyHashable: Any] {
    // Some constants can be safely read only on the main thread
    let (statusBarHeight, deviceName, systemFonts) = performSynchronouslyOnMainActor {
      return (
        getStatusBarHeight(),
        getDeviceName(),
        getSystemFontNames()
      )
    }
    #if DEBUG
    #endif
  }
}

private func getDeviceName() -> String {
  #if os(iOS) || os(tvOS)
  return UIDevice.current.name
  #elseif os(macOS)
  return ProcessInfo.processInfo.hostName
  #endif
}
`;
    writeFileSync(file, source); patchExpoComputerName(root);
    const patched = readFileSync(file, "utf8");
    expect(patched).toContain("SCDynamicStoreCopyComputerName(nil, nil)");
    expect(patched).toContain("#if os(macOS)\n    let systemFonts = (CTFontManagerCopyAvailableFontFamilyNames()");
    expect(patched).toContain(`#else\n${fonts}    #endif\n`);
    patchExpoComputerName(root); expect(readFileSync(file, "utf8")).toBe(patched);
    // An install that an earlier Spark patched still gets the font change.
    writeFileSync(file, patched.replace(/ {4}#if os\(macOS\)\n {4}let systemFonts[^]*?#else\n/, "").replace(`${fonts}    #endif\n`, fonts));
    patchExpoComputerName(root); expect(readFileSync(file, "utf8")).toBe(patched);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
