import { SparkError } from "@legendapp/spark-desktop-app/src/contracts";
import type { FileScanOptions, FileScanResult } from "@legendapp/spark-file-system";
import type { GrepMatch, GrepResult, MultiGrepOptions } from "./FFF.nitro";

export type SearchFiles = {
  scanFiles(paths: readonly string[], options: FileScanOptions): Promise<FileScanResult>;
  readText(path: string): Promise<string>;
  stat(path: string): Promise<{ size: number; modifiedAt: number }>;
};

type IndexedFile = { path: string; name: string; relativePath: string };

const maxIndexedFiles = 50_000;
const skippedFolders = /(^|\/)(node_modules|\.git)\//;

export function utf8Length(text: string): number {
  let bytes = 0;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code < 0xdc00 && index + 1 < text.length) {
      bytes += 4;
      index += 1;
    } else bytes += 3;
  }
  return bytes;
}

/** A pattern with no capitals matches any case. */
export function plainMatcher(patterns: readonly string[], smartCase = true): RegExp {
  const caseless = smartCase && patterns.every(pattern => pattern === pattern.toLowerCase());
  const source = patterns.map(pattern => pattern.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&")).join("|");
  return new RegExp(source, caseless ? "giu" : "gu");
}

export type LineMatch = Pick<GrepMatch, "lineNumber" | "col" | "byteOffset" | "lineContent" | "matchRanges" | "contextBefore" | "contextAfter">;

/** One result for each matching line. Offsets, columns and ranges count UTF-8 bytes, as FFF does. */
export function matchLines(text: string, matcher: RegExp, { limit = Infinity, before = 0, after = 0 } = {}): LineMatch[] {
  const lines = text.split("\n");
  const matches: LineMatch[] = [];
  let byteOffset = 0;
  for (const [index, raw] of lines.entries()) {
    if (matches.length >= limit) break;
    const matchRanges = [...raw.matchAll(matcher)].filter(match => match[0]).map(match => {
      const start = utf8Length(raw.slice(0, match.index));
      return { start, end: start + utf8Length(match[0]) };
    });
    if (matchRanges.length) {
      matches.push({
        lineNumber: index + 1,
        col: matchRanges[0].start,
        byteOffset,
        lineContent: raw.replace(/\r$/, ""),
        matchRanges,
        contextBefore: lines.slice(Math.max(0, index - before), index),
        contextAfter: lines.slice(index + 1, index + 1 + after),
      });
    }
    byteOffset += utf8Length(raw) + 1;
  }
  return matches;
}

/** Text search over a folder. It lists the folder once, again after markStale, and reads each file as it searches. */
export function createTextSearch(files: SearchFiles, basePath: string, now: () => number = Date.now) {
  let index: Promise<IndexedFile[]> | undefined;
  let searches = 0;

  async function list(): Promise<IndexedFile[]> {
    const found: IndexedFile[] = [];
    // Stops a huge folder from filling memory.
    const full = new AbortController();
    try {
      await files.scanFiles([basePath], {
        signal: full.signal,
        onBatch: batch => {
          for (const file of batch.files) if (!skippedFolders.test(file.relativePath)) found.push(file);
          if (found.length >= maxIndexedFiles) full.abort();
        },
      });
    } catch (error) {
      if (!full.signal.aborted) throw error;
    }
    return found;
  }

  function ready(): Promise<IndexedFile[]> {
    if (!index) {
      const listing = list();
      index = listing;
      // A failed listing is tried again next time.
      listing.catch(() => { if (index === listing) index = undefined; });
    }
    return index;
  }

  return {
    ready,
    markStale() { index = undefined; },
    cancel() { searches += 1; },
    /** The cursor counts files, so a file is always finished before the page ends. */
    async grep(options: MultiGrepOptions): Promise<GrepResult> {
      const {
        patterns, cursor = 0, pageSize = 50, maxMatchesPerFile, maxFileSize = 10_000_000, smartCase, timeBudgetMs, enforceTimeBudget = false,
        beforeContext, afterContext,
      } = options;
      const wanted = patterns.filter(Boolean);
      if (!wanted.length) throw new SparkError("E_INVALID_ARGUMENT", "Expected text to search for");
      const matcher = plainMatcher(wanted, smartCase);
      const search = searches;
      const listed = await ready();
      const started = now();
      const items: GrepMatch[] = [];
      let next = cursor;
      while (next < listed.length && items.length < pageSize && search === searches) {
        if (next > cursor && enforceTimeBudget && timeBudgetMs !== undefined && now() - started >= timeBudgetMs) break;
        const file = listed[next];
        next += 1;
        // Binary files, and files that were removed since the listing, have no text to search.
        const text = await files.readText(file.path).catch(() => undefined);
        if (text === undefined || text.length > maxFileSize) continue;
        const lines = matchLines(text, matcher, { limit: maxMatchesPerFile, before: beforeContext, after: afterContext });
        if (!lines.length) continue;
        const info = await files.stat(file.path).catch(() => ({ size: utf8Length(text), modifiedAt: 0 }));
        for (const line of lines) {
          items.push({
            ...line, relativePath: file.relativePath, fileName: file.name, size: info.size, modified: Math.floor(info.modifiedAt / 1000),
            gitStatus: "", isBinary: false, isDefinition: false, totalFrecencyScore: 0, accessFrecencyScore: 0, modificationFrecencyScore: 0,
          });
        }
      }
      return {
        items, totalMatched: items.length, totalFilesSearched: next - cursor, totalFiles: listed.length, filteredFileCount: listed.length,
        ...(next < listed.length && { nextCursor: next }),
      };
    },
  };
}
