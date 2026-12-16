import { getDirectory, mkdir, remove, writeText } from "@legendapp/spark/files";
import { FileFinder } from "@legendapp/spark/fff";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function rejects(promise: Promise<unknown>, reason: string) {
  try {
    await promise;
  } catch (error) {
    assert(String(error).includes(reason), String(error));
    return;
  }
  throw new Error("Expected rejection containing " + reason);
}

async function watchEvent(event: Promise<void>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([event, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("watch event timeout")), 5000);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

export async function checks() {
  const root = (await getDirectory("temp")) + "/fff-" + Date.now();
  const left = root + "/left";
  const right = root + "/right";
  const opened: FileFinder[] = [];
  try {
    await mkdir(left + "/src");
    await mkdir(right);
    await writeText(left + "/src/alpha.ts", "// before\nexport function needle() {}\n// after\n");
    await writeText(left + "/beta.md", "needle\n");
    await writeText(right + "/gamma.md", "independent\n");
    const a = await FileFinder.create({
      basePath: left, historyDbPath: root + "/history", frecencyDbPath: root + "/frecency",
    });
    opened.push(a);
    assert(!(await a.getScanProgress()).isScanning, "create returned before the scan finished");
    assert((await a.fileSearch("alpha")).items[0]?.fileName === "alpha.ts", "immediate search");
    const b = await FileFinder.create({ basePath: right, waitForScan: false });
    opened.push(b);
    assert(await b.waitForScan(), "right scan timeout");
    assert((await a.getScanProgress()).scannedFilesCount === 2, "progress");
    assert((await b.fileSearch("alpha")).items.length === 0, "workspace isolation");
    assert(await a.trackQuery("alpha", left + "/src/alpha.ts"), "track query");
    assert(await a.getHistoricalQuery(0) === "alpha", "query history");
    assert(JSON.parse(await a.healthCheck(left)).version === "0.12.1", "engine version");
    assert(await a.waitForIndexReady(), "left index timeout");
    const snapshot = root + "/index.fff";
    assert(await a.saveLayer(0, snapshot) > 0, "save snapshot");
    const mapped = await FileFinder.openMapped(left, snapshot);
    opened.push(mapped);
    assert(await mapped.layerFileCount(0) === 2, "mapped index");
    await mapped.close();
    opened.pop();
    const files = await a.fileSearch("alpa:42");
    assert(files.location?.line === 42 && files.items[0]?.fileName === "alpha.ts", "fuzzy path and line");
    assert((await a.glob("*.md")).items[0]?.fileName === "beta.md", "glob");
    assert((await a.directorySearch("src")).items[0]?.dirName === "src/", "directory");
    assert((await a.mixedSearch("alpha")).items[0]?.file?.fileName === "alpha.ts", "mixed");
    const result = await a.grep("*.ts needle", { beforeContext: 1, afterContext: 1, classifyDefinitions: "classify" });
    const match = result.items[0];
    assert(result.items.length === 1 && match.lineNumber === 2 && match.isDefinition, "definition and filter");
    assert(match.matchRanges[0].start === 16 && match.matchRanges[0].end === 22, "byte range");
    assert(match.contextBefore[0].includes("before") && match.contextAfter[0].includes("after"), "context");
    assert((await a.grep("need.e", { mode: "regex" })).items.length === 2, "regex");
    assert((await a.grep("needle", { mode: "fuzzy" })).items.length > 0, "fuzzy grep");
    assert((await a.multiGrep({ patterns: ["needle", "missing"] })).items.length === 2, "multiGrep");
    const first = await a.grep("needle", { pageSize: 1 });
    assert(first.nextCursor, "pagination cursor");
    const next = await a.grep("needle", { cursor: first.nextCursor, pageSize: 1 });
    assert(next.items.length && next.items[0].relativePath !== first.items[0].relativePath, "pagination");
    await rejects(a.fileSearch("bad", { pageSize: -1 }), "integer");
    await rejects(a.grep("bad\0query"), "NUL");
    assert(await a.waitForWatcher(), "watcher timeout");
    let notify!: () => void;
    const changed = new Promise<void>(resolve => { notify = resolve; });
    const id = await a.watch(events => {
      if (events.some(e => e.path.endsWith("added.md"))) notify();
    });
    await writeText(left + "/added.md", "newcontent");
    await watchEvent(changed);
    await a.unwatch(id);
    assert((await a.grep("newcontent")).items[0]?.fileName === "added.md", "incremental update");
    const pending = Array.from({ length: 40 }, () => a.grep("needle"));
    const outcomes = Promise.allSettled(pending);
    a.cancelSearches();
    const latest = await a.grep("newcontent");
    const settled = await outcomes;
    assert(latest.items.length === 1 && settled.some(r => r.status === "rejected"), "rapid search cancellation");
    for (const result of settled) {
      if (result.status === "rejected") assert(String(result.reason).includes("cancelled"), String(result.reason));
    }
    assert(await b.waitForWatcher(), "right watcher timeout");
    let disposed = false;
    const delivered = new Promise<void>((resolve, reject) => {
      b.watch(events => {
        if (disposed || !events.some(e => e.path.endsWith("dispose.md"))) return;
        disposed = true;
        const outstanding = b.grep("independent");
        b.dispose();
        opened.pop();
        outstanding.then(() => resolve(), error => String(error).includes("cancelled") ? resolve() : reject(error));
      }).then(() => writeText(right + "/dispose.md", "updated")).catch(reject);
    });
    await watchEvent(delivered);
    await a.close();
    await a.close();
    await rejects(a.getScanProgress(), "closed");
  } finally {
    await Promise.all(opened.map(f => f.close()));
    await remove(root, { recursive: true });
  }
}

export async function benchmark(basePath: string, stage: (name: string) => Promise<void>) {
  await stage("baseline");
  const start = performance.now();
  const finder = await FileFinder.create({ basePath });
  const created = performance.now();
  try {
    assert(!(await finder.getScanProgress()).isScanning, "benchmark scan incomplete");
    assert(await finder.waitForIndexReady(120000), "index timeout");
    const ready = performance.now();
    const progress = await finder.getScanProgress();
    await stage("indexed");
    const file = () => finder.fileSearch("index", { pageSize: 30 });
    const grep = () => finder.grep("export function", { pageSize: 30 });
    async function measure(search: typeof file | typeof grep) {
      const count = (await search()).items.length;
      const ms: number[] = [];
      for (let i = 0; i < 50; i++) {
        const t = performance.now();
        await search();
        ms.push(performance.now() - t);
      }
      ms.sort((a, b) => a - b);
      return { count, median: ms[24], p95: ms[47], ms };
    }
    const filename = await measure(file);
    const content = await measure(grep);
    const gaps: number[] = [];
    let last = performance.now();
    const pending: Promise<unknown>[] = [];
    for (let i = 0; i < 60; i++) {
      finder.cancelSearches();
      pending.push(finder.grep("fff-no-such-text-" + i, {
        timeBudgetMs: 20, enforceTimeBudget: true,
      }).catch(error => {
        if (!String(error).includes("cancelled")) throw error;
      }));
      await new Promise(resolve => setTimeout(resolve, 16));
      const now = performance.now();
      gaps.push(now - last);
      last = now;
    }
    finder.cancelSearches();
    const t = performance.now();
    await grep();
    const latest = performance.now() - t;
    await Promise.all(pending);
    return { progress, create: created - start, ready: ready - start, filename, content, latest, gaps };
  } finally {
    await finder.close();
    await stage("closed");
  }
}
