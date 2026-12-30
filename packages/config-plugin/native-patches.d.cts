export function guardWindowsDirectory(directory: string): void;
export function guardWindowsConfig(root: string): void;
export function prepareNativePatches(root: string, installed?: { name: string; root: string; json: any }[]): Record<string, { root: string }>;
export function removeExpoApplicationAlias(reactNativeMacOSRoot: string, expoModulesCoreRoot: string): void;
export function patchExpoComputerName(expoModulesCoreRoot: string): void;
export type AppPatch = { version?: string; file: string; thirdParty: boolean; error?: string; bytes: Buffer };
export function appPatchEntries(root: string, app: any): [string, AppPatch][];
export function appPatches(root: string, app: any): Record<string, AppPatch>;
export type PatchLayer = { text: string; applied?: string; apply: boolean; error(relative: string): string } | undefined;
export function layerPatches(packageRoot: string, name: string, layers: PatchLayer[], options?: { dryRun?: boolean }): void;
export function resolveManifest(req: NodeJS.Require, name: string): string;
export function withoutReceipt(manifest: string): string;
export function appPatchIssues(root: string): string[];
export function onPatchWrite(listener: (() => void) | undefined): void;

export function applyRequiredPatch(root: string, name: string, version: string): void;
