import React, { useEffect, useState } from "react";
import { Button, ScrollView, Text, TextInput, View } from "react-native";
import { writeText } from "@legendapp/spark/files";
import { FileFinder } from "@legendapp/spark/fff";
import { benchmark, checks } from "./checks";
import { report, repository } from "./config";

async function runChecks() {
  try {
    await checks();
    const measurements = repository && await benchmark(repository, async name => {
      if (report) {
        await writeText(report + ".stage", name);
        await new Promise(resolve => setTimeout(resolve, 500));
      }
    });
    if (report) await writeText(report, JSON.stringify({ passed: true, measurements }));
    return "Checks passed";
  } catch (error) {
    if (report) await writeText(report, JSON.stringify({ passed: false, error: String(error) }));
    throw error;
  }
}

function Workspace({ path }: { path: string }) {
  const [finder, setFinder] = useState<FileFinder>();
  const [query, setQuery] = useState("");
  const [version, refresh] = useState(0);
  const [status, setStatus] = useState("Opening…");
  const [rows, setRows] = useState<string[]>([]);
  useEffect(() => {
    let active = true;
    let instance: FileFinder | undefined;
    async function open() {
      const f = await FileFinder.create({ basePath: path, waitForScan: false });
      if (!active) return f.dispose();
      instance = f;
      const progress = await f.getScanProgress();
      if (active) setStatus("Indexing · " + progress.scannedFilesCount + " files");
      if (!await f.waitForScan(120000)) throw new Error("Scan timeout");
      if (!active) return;
      if (!await f.waitForWatcher()) throw new Error("Watcher timeout");
      if (!active) return;
      await f.watch(() => { if (active) refresh(n => n + 1); });
      const { scannedFilesCount } = await f.getScanProgress();
      if (!active) return;
      setStatus(scannedFilesCount + " files at open · watching");
      setFinder(f);
    }
    open().catch(error => { if (active) setStatus(String(error)); });
    return () => { active = false; instance?.dispose(); };
  }, [path]);

  useEffect(() => {
    if (!finder) return;
    let current = true;
    finder.cancelSearches();
    async function search(f: FileFinder) {
      if (!query) return setRows([]);
      const files = await f.fileSearch(query, { pageSize: 8 });
      if (!current) return;
      const content = await f.grep(query, { pageSize: 30, timeBudgetMs: 40, enforceTimeBudget: true });
      if (current) setRows([
        ...files.items.map(file => file.relativePath),
        ...content.items.map(m => m.relativePath + ":" + m.lineNumber + "  " + m.lineContent.trim()),
      ]);
    }
    search(finder).catch(error => { if (current) setStatus(String(error)); });
    return () => { current = false; };
  }, [finder, query, version]);

  return <View style={{ flex: 1, gap: 8 }}>
    <Text>{path}</Text>
    <Text>{status}</Text>
    <TextInput placeholder="Search filenames and contents" value={query} onChangeText={setQuery} />
    <ScrollView>{rows.map((row, index) => <Text key={index} numberOfLines={1}>{row}</Text>)}</ScrollView>
  </View>;
}

export default function App() {
  const [status, setStatus] = useState("Running native checks…");
  const [path, setPath] = useState(repository);
  const [roots, setRoots] = useState<string[]>([]);
  useEffect(() => { runChecks().then(setStatus, error => setStatus(String(error))); }, []);
  return <View style={{ flex: 1, padding: 28, gap: 16 }}>
    <Text style={{ fontSize: 24 }}>Workspace search</Text>
    <Text>{status}</Text>
    <TextInput placeholder="Absolute directory path" value={path} onChangeText={setPath} />
    <Button title="Open workspace" disabled={!path || roots.includes(path)} onPress={() => setRoots([...roots, path])} />
    <View style={{ flex: 1, flexDirection: "row", gap: 20 }}>
      {roots.map(root => <View key={root} style={{ flex: 1 }}>
        <Workspace path={root} />
        <Button title="Close" onPress={() => setRoots(roots.filter(r => r !== root))} />
      </View>)}
    </View>
  </View>;
}
