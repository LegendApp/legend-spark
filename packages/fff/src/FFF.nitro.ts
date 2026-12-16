import type { HybridObject } from "react-native-nitro-modules";

export interface InitOptions {
  basePath: string;
  /** Wait for initial file discovery (up to 120 seconds). Set false to observe scan progress. */
  waitForScan?: boolean;
  frecencyDbPath?: string;
  historyDbPath?: string;
  disableMmapCache?: boolean;
  disableContentIndexing?: boolean;
  disableWatch?: boolean;
  aiMode?: boolean;
  cacheBudgetMaxFiles?: number;
  cacheBudgetMaxBytes?: number;
  cacheBudgetMaxFileSize?: number;
  enableFsRootScanning?: boolean;
  enableHomeDirScanning?: boolean;
  followSymlinks?: boolean;
}

export interface SearchOptions {
  maxThreads?: number;
  currentFile?: string;
  comboBoostMultiplier?: number;
  minComboCount?: number;
  pageIndex?: number;
  pageSize?: number;
}

export interface GlobOptions {
  maxThreads?: number;
  currentFile?: string;
  pageIndex?: number;
  pageSize?: number;
}

export interface FileItem {
  relativePath: string;
  fileName: string;
  size: number;
  modified: number;
  accessFrecencyScore: number;
  modificationFrecencyScore: number;
  totalFrecencyScore: number;
  gitStatus: string;
  isBinary: boolean;
}

export interface Score {
  total: number;
  baseScore: number;
  filenameBonus: number;
  specialFilenameBonus: number;
  frecencyBoost: number;
  distancePenalty: number;
  currentFilePenalty: number;
  comboMatchBoost: number;
  pathAlignmentBonus: number;
  exactMatch: boolean;
  matchType: string;
}

export interface Location {
  line: number;
  col?: number;
  endLine?: number;
  endCol?: number;
}

export interface SearchResult {
  items: FileItem[];
  scores: Score[];
  totalMatched: number;
  totalFiles: number;
  location?: Location;
}

export interface DirItem {
  relativePath: string;
  dirName: string;
  maxAccessFrecency: number;
}

export interface DirSearchOptions {
  maxThreads?: number;
  currentFile?: string;
  pageIndex?: number;
  pageSize?: number;
}

export interface DirSearchResult {
  items: DirItem[];
  scores: Score[];
  totalMatched: number;
  totalDirs: number;
}

export interface MixedItem {
  file?: FileItem;
  directory?: DirItem;
}

export interface MixedSearchResult {
  items: MixedItem[];
  scores: Score[];
  totalMatched: number;
  totalFiles: number;
  totalDirs: number;
  location?: Location;
}

export interface ScanProgress {
  scannedFilesCount: number;
  isScanning: boolean;
  isWatcherReady: boolean;
  isWarmupComplete: boolean;
}

export type WatchEventKind = "created" | "modified" | "removed" | "rescan" | "renamed";
export interface WatchEvent {
  path: string;
  kind: WatchEventKind;
  from?: string;
}

export interface WatchOptions {
  ignore?: string[];
}

export type GrepMode = "plain" | "regex" | "fuzzy";
export type DefinitionMode = "off" | "classify" | "definition_only" | "usage_only";
export interface GrepOptions {
  maxFileSize?: number;
  maxMatchesPerFile?: number;
  smartCase?: boolean;
  cursor?: number;
  mode?: GrepMode;
  timeBudgetMs?: number;
  enforceTimeBudget?: boolean;
  beforeContext?: number;
  afterContext?: number;
  pageSize?: number;
  classifyDefinitions?: DefinitionMode;
}

export interface GrepMatch {
  relativePath: string;
  fileName: string;
  gitStatus: string;
  size: number;
  modified: number;
  isBinary: boolean;
  totalFrecencyScore: number;
  accessFrecencyScore: number;
  modificationFrecencyScore: number;
  lineNumber: number;
  col: number;
  byteOffset: number;
  lineContent: string;
  matchRanges: MatchRange[];
  fuzzyScore?: number;
  contextBefore: string[];
  contextAfter: string[];
  isDefinition: boolean;
}

export interface GrepResult {
  items: GrepMatch[];
  totalMatched: number;
  totalFilesSearched: number;
  totalFiles: number;
  filteredFileCount: number;
  nextCursor?: number;
  regexFallbackError?: string;
}

export interface MultiGrepOptions {
  patterns: string[];
  constraints?: string;
  maxFileSize?: number;
  maxMatchesPerFile?: number;
  smartCase?: boolean;
  cursor?: number;
  timeBudgetMs?: number;
  enforceTimeBudget?: boolean;
  beforeContext?: number;
  afterContext?: number;
  pageSize?: number;
  classifyDefinitions?: DefinitionMode;
}

export interface MatchRange {
  start: number;
  end: number;
}

export interface FileFinder extends HybridObject<{ ios: "c++" }> {
  fileSearch(query: string, options?: SearchOptions): Promise<SearchResult>;
  glob(pattern: string, options?: GlobOptions): Promise<SearchResult>;
  directorySearch(query: string, options?: DirSearchOptions): Promise<DirSearchResult>;
  mixedSearch(query: string, options?: SearchOptions): Promise<MixedSearchResult>;
  grep(query: string, options?: GrepOptions): Promise<GrepResult>;
  multiGrep(options: MultiGrepOptions): Promise<GrepResult>;
  scanFiles(): Promise<void>;
  isScanning(): Promise<boolean>;
  getBasePath(): Promise<string>;
  getScanProgress(): Promise<ScanProgress>;
  waitForScan(timeoutMs?: number): Promise<boolean>;
  waitForIndexReady(timeoutMs?: number): Promise<boolean>;
  waitForWatcher(timeoutMs?: number): Promise<boolean>;
  reindex(newPath: string): Promise<void>;
  refreshGitStatus(): Promise<number>;
  trackQuery(query: string, selectedFilePath: string): Promise<boolean>;
  getHistoricalQuery(offset: number): Promise<string | undefined>;
  watch(callback: (events: WatchEvent[]) => void, pattern?: string, options?: WatchOptions): Promise<number>;
  unwatch(id: number): Promise<void>;
  healthCheck(testPath?: string): Promise<string>;
  listLayers(): Promise<string>;
  layerFileCount(layer: number): Promise<number>;
  saveLayer(layer: number, filePath: string): Promise<number>;
  mapLayer(filePath: string): Promise<number>;
  loadLayer(filePath: string): Promise<number>;
  loadBase(filePath: string): Promise<number>;
  cancelSearches(): void;
  close(): Promise<void>;
}

export interface FffFactory extends HybridObject<{ ios: "c++" }> {
  create(options: InitOptions): Promise<FileFinder>;
  openMapped(basePath: string, indexPath: string): Promise<FileFinder>;
  healthCheckStatic(testPath?: string): Promise<string>;
}
