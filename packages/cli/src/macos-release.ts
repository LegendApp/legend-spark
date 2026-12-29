import os from "node:os";

// Shared by the compiler invocation and runtime cache fingerprint.
export const macOSReleaseSettings = [
  "DEPLOYMENT_POSTPROCESSING=YES",
  "DEAD_CODE_STRIPPING=YES",
  // Preserve the storage lookup used by patched MMKV through Xcode's final strip.
  'STRIPFLAGS=-i -s "$(OBJROOT)/spark-exports.txt"',
  "LLVM_LTO=YES_THIN",
  "GCC_OPTIMIZATION_LEVEL=z",
  // ld (ld-27037, Xcode 27) gives _objc_msgSend two GOT slots and, from identical inputs, assigns the fast Objective-C
  // selector stubs and other references to them in a varying order, so two links of the same objects differ. With
  // small stubs every link is identical; they are also smaller, as the size-optimized release asks.
  "OTHER_LDFLAGS=$(inherited) -Wl,-objc_stubs_small",
];

/**
 * Compiled code names its source files, in assertions and logs, and would tell who built the app and where. Folders of the
 * app become relative. Of the prefixes that match, the last applies, so a project's own flags go after these.
 */
export function macOSSourcePathSettings(root: string, mode: string, home = os.homedir()) {
  if (mode !== "go" || !process.env.SPARK_RELEASE_REVISION) return [];
  const flags = [home, root].map(folder => `"-fmacro-prefix-map=${folder}/="`).join(" ");
  return [`OTHER_CFLAGS=${flags} $(inherited)`, `OTHER_CPLUSPLUSFLAGS=${flags} $(inherited)`, "SWIFT_UPCOMING_FEATURE_CONCISE_MAGIC_FILE=YES"];
}
