export type AppEntry = "expo" | "direct";
export type ExpoModulesMode = "auto" | boolean;
export interface EntryGraphAnalysis {
  captured: boolean;
  entry?: string;
  /** Whether the entry reaches @legendapp/spark/app-entry. */
  managed?: boolean;
  /** Expo packages first reached from the entry, each with one shortest import chain. */
  expo?: { package: string; chain: string[] }[];
}
export interface AppEntrySelection {
  entry: AppEntry;
  expoModules: ExpoModulesMode;
  managed: boolean;
  reason: string;
  expo: { package: string; chain: string[] }[];
}
export const entries: Record<AppEntry, string>;
export function analyzeEntryGraph(entryPoint: string, graph: { dependencies: Map<string, { dependencies?: Map<string, { absolutePath?: string }> }> }, root: string): EntryGraphAnalysis;
/** Throws when macos.expoModules is false and the captured graph reaches Expo. */
export function selectAppEntry(expoModules: unknown, analysis: EntryGraphAnalysis | undefined): AppEntrySelection;
export function appEntryPlan(root: string, env?: Record<string, string | undefined>): AppEntry;
