# Workspace search for macOS

This example uses the Spark blank app for React Native macOS. From the repository root, install with Bun 1.3.14, then create an isolated consumer. Packing the local Spark SDK builds the native library with rustup and Xcode.

```sh
bun install --frozen-lockfile
bun run pack:local
export DEMO="$(mktemp -d)/FffExample"
bun -e 'import { create } from "./packages/cli/src/create.ts"; await create(process.env.DEMO, process.cwd()+"/artifacts/packages/manifest.json", "macos", false, undefined, "bun")'
cp examples/fff/{App.tsx,config.ts,checks.ts} "$DEMO/"
cd "$DEMO"
bun run build
bun run spark open
```

On launch, the app runs integration checks against two temporary directories. It displays the first failure or “Checks passed”. Add two absolute project paths to open independent search panes. Type a filename or phrase. Save a matching file in either project to trigger a refresh. Closing a pane disposes its native finder.

For a benchmark, set `repository` in the copied config.ts to an absolute checkout path and `report` to a new writable JSON path outside that checkout before building. The app writes the test outcome and raw timings in milliseconds. It writes a sibling .stage file with baseline, indexed and closed markers and holds each state for 500 ms for RSS sampling. Sample the app PID with `ps -o rss= -p "$pid"` every 100 ms. The first samples at each marker capture the settled state before work resumes. RSS includes Hermes, native caches, memory maps and the allocator.

Creation now includes the initial file scan. The historical sample below measured creation before the scan.

The benchmark starts after fixture checks, creates a fresh finder, waits for indexing, warms each query once, then measures 50 sequential filename and 50 plain content searches through JS with a requested page size of 30. The final burst submits 60 changing no-match queries with a 20 ms enforced budget and a 16 ms timer between requests. The report includes timer gaps and latency to the final matching query. These measure JS scheduling and result delivery, not rendered frames.

## Sample run

The [raw report](benchmark.json) is one indicative Release run on a shared M5 Pro running macOS 27.3 with Hermes, React Native macOS 0.83.0, Spark 0.0.7 and Nitro 0.37.0. The T3 Code checkout at 353d8e60c8 yielded 33,676 indexed files. Other builds could run concurrently. This is a warm filesystem measurement with a fresh finder.

- Creation took 0.09 ms and index readiness took 510 ms from the start of creation.
- Filename search for `index` took 0.62 ms median and 0.70 ms p95. Plain grep for `export function` took 0.70 ms median and 0.80 ms p95. Grep returned 32 hits with a requested page size of 30 because fff paginates by file.
- The largest JS timer gap during rapid input was 17.10 ms for a 16 ms request. The final matching query resolved in 0.95 ms.
- Process RSS was 107 MiB before creation, peaked at a sampled 245 MiB and settled at 181 MiB in the first half second after close. RSS includes retained process allocations. This short run cannot establish long-term leak behavior.
