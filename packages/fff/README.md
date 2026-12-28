# @legendapp/spark/fff

In-process [fff](https://github.com/dmtrKovalenko/fff/tree/3a8d621eaaa938c72724d9b9c280cf9bbb749c0b) search for React Native macOS. Each Nitro Hybrid Object owns one Rust index. Queries cross the C ABI directly from C++. There is no runtime server, command-line tool or Node dependency.

## Install

Use macOS 14+, Xcode, CocoaPods and a custom native build. This repository uses React Native macOS 0.83.2, React Native 0.83.10 and Spark's patched Nitro Modules 0.37.0. Keep the app's existing Nitro installation if it has that pin. The universal static archive targets arm64 and x86_64. Only arm64 has been exercised in the app. Windows and iOS have only `multiGrep`, which searches in JavaScript without an index; the other methods reject. Windows leaves out `.git` and `node_modules`. Other platforms are disabled. Nitrogen uses its iOS target for the shared Apple registration code.

Import the finder from the Spark SDK and run `spark build` for a custom runtime. Spark bundles the private `@legendapp/spark-fff` module and its universal archive. No separate package install is needed.

For SDK development on macOS, install rustup. Packing Spark builds the archive if the build inputs or binary changed. Run `bun run build:native` here to force a rebuild. The script verifies the pinned fff-c 0.12.1 header and license, builds both Apple targets with Rust 1.100.0 and Cargo.lock, and marks the Rust unwind personality weak so another statically linked Rust library can supply it. Regenerate the checked-in bindings with `bun run generate` after changing the spec.

## Search

`create()` waits up to 120 seconds for initial file discovery and rejects on timeout.
Content indexing continues in the background. Pass `waitForScan: false` to get
the finder early, read `getScanProgress()` and call `waitForScan()` before relying
on complete results. Use `waitForIndexReady()` before changing index layers.

```ts
import { FileFinder } from "@legendapp/spark/fff";

const finder = await FileFinder.create({ basePath: "/absolute/project" });
try {
  const files = await finder.fileSearch("src/index:42", { pageSize: 20 });
  const page = await finder.grep("*.ts export function", {
    mode: "plain",
    beforeContext: 1,
    afterContext: 1,
    classifyDefinitions: "classify",
    pageSize: 30,
  });
  // Pass page.nextCursor as cursor with the same query and options to continue.
} finally {
  await finder.close();
}
```

The [Nitro spec](src/FFF.nitro.ts) lists all options and result fields. The API follows fff-node with these conventions.

- Calls return promises and reject with native errors. Waits default to 5000 ms and resolve to false on timeout. Use getScanProgress for a snapshot. Waits occupy this finder's queue, so request progress before a wait or between short waits.
- fileSearch, mixedSearch, glob and directorySearch accept pageIndex and pageSize. Scores align with items. Directory names include a trailing separator. Mixed entries contain either file or directory. Locations use line, optional col and optional endLine/endCol.
- grep accepts plain, regex or fuzzy mode. An invalid regex can fall back to literal matching with regexFallbackError. Use fff query constraints such as `*.md needle`. multiGrep takes literal patterns and a separate constraints string. Definition modes are off, classify, definition_only and usage_only. Results use one-based lines and zero-based UTF-8 byte columns. Ranges are half-open {start, end} byte offsets, so convert before slicing UTF-16 JS strings. nextCursor is a numeric file offset or undefined. Keep pages small since JS still materializes results.
- For live input, call cancelSearches() before the next query, catch superseded rejections and use a request counter to ignore already delivered responses. Cancellation skips queued searches and discards stale completions. It cannot interrupt an active C call. Set timeBudgetMs with enforceTimeBudget to bound grep work. Other calls run in order on the same finder. Independent finders share Nitro worker capacity.
- File changes update the index by default. Await waitForWatcher() before editing. `const id = await finder.watch(events => refresh(events), "**/*.md", { ignore: ["build"] })` subscribes to batches. Omit the pattern for the whole tree. Use `await finder.unwatch(id)`. Already dispatched JS events can still arrive. Handle rescan events by refreshing results.
- The default ripgrep walker respects Git and ignore files. Custom walker rules and disabling Git or ignore files require the optional zlob backend, which is not bundled. Process-wide logging and crash handlers are left to the app. Reindexing resets custom cache limits in fff 0.12.1. Create a new finder to retain the same limits for a different path.
- Git detection defaults on. Use refreshGitStatus after repository changes. Supply writable frecencyDbPath and historyDbPath for persistent ranking and query history. Pass an absolute selected path to trackQuery. Omit these paths for no persistent database. disableMmapCache also disables content indexing by default. Numeric fields use JS numbers with the usual safe integer limit.
- healthCheck, healthCheckStatic and listLayers return upstream JSON strings. Parse them when needed. Only open or map trusted, intact snapshots produced by the same build and platform. Replace snapshots atomically and never overwrite a mapped file. Wait for indexing to complete before changing layers.
- close() is idempotent, rejects new work, cancels searches and completes after accepted non-search work and native destruction. Nitro dispose() invalidates the JS object immediately and schedules the same cleanup. Explicitly close subscriptions and finders on unmount, particularly when callbacks capture their finder. GC is only a fallback.

See [the example](../../examples/fff) for the macOS app, integration checks and benchmark.
