import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { readSdkSurface, type SdkSurface } from "../scripts/api-surface.ts";
import { checkCoverage, formatCoverage, type CoverageReport } from "../scripts/e2e/coverage.ts";
import { collect } from "../scripts/e2e/files.ts";
import { checkFlow, checkRegistry, formatDiagnostic } from "../scripts/e2e/format/parser.ts";
import { plan } from "../scripts/e2e/gate/plan.ts";
import { outcome, run } from "./subprocess.ts";

const FIXTURES = "tests/fixtures/e2e-coverage";
const SURFACE: SdkSurface = {
  "./windows": { values: ["getWindowAvailability", "openWindow"], types: ["WindowOpenOptions"], flags: { getWindowAvailability: ["().available"] } },
  "./ui": { values: ["getControlAvailability"], types: [], flags: { getControlAvailability: ["(button).available", "(select).available"] } },
  "./config": { values: [], types: [], flags: {} },
  "./package.json": { values: [], types: [], flags: {} },
};
const coverage = (fixture: string, surface = SURFACE) =>
  checkCoverage(collect(path.join(FIXTURES, fixture)).map(([file, kind]) => ({ file, kind, source: readFileSync(file, "utf8") })), surface);
const coveredBy = (report: CoverageReport) => Object.fromEntries(report.surface.map(item => [item.id, item.coveredBy]));
const problems = (report: CoverageReport) => report.problems.map(problem => `${problem.area} ${formatDiagnostic(problem).replace(`${FIXTURES}/broken/`, "")}`);

test("registered update checks are listed by flows", () => {
  const files = collect("e2e").map(([file, kind]) => ({ file, kind, source: readFileSync(file, "utf8") }));
  const report = checkCoverage(files, {});
  expect(report.problems.filter(problem => problem.area === "updates" && problem.rule === "no-flow")).toEqual([]);
});

describe("coverage engine", () => {
  test("complete coverage passes", () => {
    const report = coverage("complete");
    expect(report.problems).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.summary).toEqual({ checks: 4, flows: 3, required: 9, covered: 9, problems: 0 });
    expect(coveredBy(report)).toEqual({
      "./windows": ["WIN-OPEN-01", "WIN-AVAIL-01"],
      "./windows#getWindowAvailability": ["WIN-AVAIL-01"],
      "./windows#openWindow": ["WIN-OPEN-01"],
      "./windows#getWindowAvailability().available": ["WIN-AVAIL-01"],
      "./ui": ["UI-CTRL-01"],
      "./ui#getControlAvailability": ["UI-CTRL-01"],
      "./ui#getControlAvailability(button).available": ["UI-CTRL-01"],
      "./ui#getControlAvailability(select).available": ["UI-CTRL-01"],
      "./config": ["CFG-PLUGIN-01"],
    });
    expect(report.checks.find(check => check.id === "WIN-OPEN-01")).toEqual({
      id: "WIN-OPEN-01", area: "windows", title: "openWindow opens a second window", covers: ["./windows#openWindow"],
      location: { file: `${FIXTURES}/complete/checks/windows.yaml`, line: 4, column: 3 }, flows: [`${FIXTURES}/complete/flows/windows/open.yaml`],
    });
  });

  test("detects every failure mode with its location and area", () => {
    const report = coverage("broken");
    expect(report.ok).toBe(false);
    expect(problems(report)).toEqual([
      "windows checks/windows.yaml:7:3: WIN-ORPHAN-01 is not listed in any flow's checks [no-flow]",
      "windows checks/windows.yaml:12:14: WIN-TYPO-01 covers ./windows#openWindw, which is not in the @legendapp/spark surface [unknown-cover]",
      "zoom checks/zoom.yaml:4:3: WIN-OPEN-01 is already registered at tests/fixtures/e2e-coverage/broken/checks/windows.yaml:4 [duplicate-check]",
      'ui flows/ui/invalid.yaml:5:3: unknown command "tapOnn" (did you mean "tapOn"?) [unknown-command]',
      "windows flows/windows/open.yaml:3:51: WIN-MISSING-01 is not registered in any e2e/checks/<area>.yaml [unregistered-check]",
    ]);
    expect(report.surface.filter(item => !item.coveredBy.length).map(item => item.id)).toEqual([
      "./windows#getWindowAvailability().available", // covering the export does not cover its flags
      "./ui#getControlAvailability(select).available", // each argument of a parameterized availability call is its own flag
      "./config", // claimed only by WIN-ORPHAN-01, which no flow lists
    ]);
    expect(report.summary).toEqual({ checks: 5, flows: 2, required: 9, covered: 6, problems: 5 });
  });

  test("an empty tree covers nothing and fails", () => {
    const report = checkCoverage([], SURFACE);
    expect([report.ok, report.problems, report.summary.covered]).toEqual([false, [], 0]);
  });

  test("type-only exports may be covered but are not required; package.json is not API", () => {
    const report = checkCoverage([
      { file: "checks/windows.yaml", kind: "registry", source: "area: windows\nprefix: WIN\nchecks:\n  WIN-A-01: { title: x, covers: [./windows#WindowOpenOptions, ./package.json] }\n" },
      { file: "flows/windows/a.yaml", kind: "flow", source: "appId: a\nname: a\nchecks: [WIN-A-01]\n---\n- launchApp\n" },
    ], SURFACE);
    expect(report.problems).toEqual([]);
    expect(report.surface.map(item => item.id)).not.toContain("./windows#WindowOpenOptions");
    expect(report.surface.map(item => item.id)).not.toContain("./package.json");
    expect(coveredBy(report)["./windows"]).toEqual(["WIN-A-01"]);
  });

  test("text output groups problems by area and lists uncovered surface by subpath", () => {
    expect(formatCoverage(coverage("broken")).replaceAll(`${FIXTURES}/broken/`, "")).toBe(`ui: 1 check, 1 listed by flows
  flows/ui/invalid.yaml:5:3: unknown command "tapOnn" (did you mean "tapOn"?) [unknown-command]
windows: 4 checks, 3 listed by flows
  checks/windows.yaml:7:3: WIN-ORPHAN-01 is not listed in any flow's checks [no-flow]
  checks/windows.yaml:12:14: WIN-TYPO-01 covers ./windows#openWindw, which is not in the @legendapp/spark surface [unknown-cover]
  flows/windows/open.yaml:3:51: WIN-MISSING-01 is not registered in any e2e/checks/<area>.yaml [unregistered-check]
zoom: 0 checks, 0 listed by flows
  checks/zoom.yaml:4:3: WIN-OPEN-01 is already registered at checks/windows.yaml:4 [duplicate-check]

Uncovered @legendapp/spark surface (covers ID = subpath + suffix):
  ./windows: #getWindowAvailability().available
  ./ui: #getControlAvailability(select).available
  ./config: (subpath)

coverage: 6 of 9 SDK subpaths, exports and availability flags covered; 5 checks, 2 flows; 5 problems
`);
    expect(formatCoverage(coverage("complete"))).toBe(`config: 1 check, 1 listed by flows
ui: 1 check, 1 listed by flows
windows: 2 checks, 2 listed by flows

coverage: 9 of 9 SDK subpaths, exports and availability flags covered; 4 checks, 3 flows; 0 problems
`);
  });
});

describe("registry covers", () => {
  test("must be well-formed, unique SDK surface IDs", () => {
    const registry = (covers: string) => checkRegistry(`area: windows\nprefix: WIN\nchecks:\n  WIN-A-01: { title: x, covers: ${covers} }\n`, "windows.yaml").diagnostics.map(formatDiagnostic);
    expect(registry('[./windows, "./windows#openWindow", "./ui#getControlAvailability(text-input).available"]')).toEqual([]);
    expect(registry("[windows#openWindow]")).toEqual(['windows.yaml:4:34: checks.WIN-A-01.covers: "windows#openWindow" is not an SDK surface ID: ./subpath, ./subpath#export or ./subpath#getXAvailability(arg).flag [schema]']);
    expect(registry("[./windows, ./windows]")).toEqual([expect.stringMatching(/^windows\.yaml:4:33: checks\.WIN-A-01\.covers: must NOT have duplicate items/)]);
    expect(registry("[]")).toEqual([expect.stringMatching(/^windows\.yaml:4:33: checks\.WIN-A-01\.covers: must NOT have fewer than 1 items/)]);
  });
});

describe("SDK surface", () => {
  const surface = readSdkSurface();

  test("has every package.json subpath, split into runtime and type-only exports", () => {
    const exports = JSON.parse(readFileSync("packages/desktop/package.json", "utf8")).exports as Record<string, string>;
    expect(Object.keys(surface)).toEqual(Object.keys(exports).sort());
    expect(surface["./windows"]!.values).toContain("openWindow");
    expect(surface["./windows"]!.types).toContain("WindowOpenOptions");
    expect(surface["./config"]).toEqual({ values: [], types: [], flags: {} });
  });

  test("type-only stars do not expose implementation helpers at runtime", () => {
    expect(surface["./auth-session"]!.values).toEqual(["createAuthSession", "digestStringAsync", "getRandomBytesAsync", "maybeCompleteAuthSession"]);
    expect(surface["./auth-session"]!.types).toContain("callbackMatches");
    expect(surface["./audio"]!.values).toEqual(["createAudioPlayer", "createMediaSession", "useAudioPlayer"]);
    expect(surface["./audio"]!.types).toContain("validateVolume");
  });

  test("derives a flag for every get*Availability export from its signature", () => {
    const flagged = Object.entries(surface).flatMap(([subpath, entry]) => Object.keys(entry.flags).sort().map(name => `${subpath}#${name}`));
    const availability = Object.entries(surface).flatMap(([subpath, entry]) => entry.values.filter(name => /^get\w*Availability$/.test(name)).map(name => `${subpath}#${name}`));
    expect(flagged).toEqual(availability);
    expect(surface["./windows"]!.flags).toEqual({ getWindowAvailability: ["().available"] });
    expect(surface["./ui"]!.flags.getControlAvailability).toEqual(["(checkbox).available", "(button).available", "(text-input).available", "(select).available", "(segmented-control).available", "(radio-group).available", "(switch).available"]);
    expect(surface["./ai"]!.flags.getAICommandAvailability).toEqual(["().claude", "().codex"]);
  });
});

describe("cli", () => {
  const cli = (...args: string[]) => run(process.execPath, ["scripts/e2e/cli.ts", "coverage", ...args]);
  // Each run type-checks the SDK surface in a fresh Bun: 1.5-5.3 s per test across 37 macos-latest CI runs
  // (p95 4.7 s), so the 5 s default timed out (job 114483581310). 20 s is nearly 4x the slowest run seen.
  const cliTimeoutMs = 20_000;

  test("--json reports problems with locations and fails", async () => {
    const result = await cli(path.join(FIXTURES, "broken"), "--json");
    expect(result.status, outcome(result)).toBe(1);
    const report = JSON.parse(result.stdout) as CoverageReport;
    expect(report.ok).toBe(false);
    expect(report.problems.map(problem => `${problem.file}:${problem.line} ${problem.rule}`)).toEqual([
      `${FIXTURES}/broken/checks/windows.yaml:7 no-flow`,
      `${FIXTURES}/broken/checks/windows.yaml:12 unknown-cover`,
      `${FIXTURES}/broken/checks/zoom.yaml:4 duplicate-check`,
      `${FIXTURES}/broken/flows/ui/invalid.yaml:5 unknown-command`,
      `${FIXTURES}/broken/flows/windows/open.yaml:3 unregistered-check`,
    ]);
    expect(report.surface.find(item => item.id === "./windows#openWindow")).toEqual({ id: "./windows#openWindow", kind: "export", subpath: "./windows", coveredBy: ["WIN-OPEN-01"] });
    expect(report.summary.covered).toBeLessThan(report.summary.required);
  }, cliTimeoutMs);

  test("text output lists the uncovered SDK surface and fails", async () => {
    const result = await cli(path.join(FIXTURES, "complete"));
    expect(result.status, outcome(result)).toBe(1);
    expect(result.stdout).toMatch(/^Uncovered @legendapp\/spark surface .*\n {2}\.\/ai: \(subpath\), #buildAIInvocation, /m);
    expect(result.stdout).toMatch(/\ncoverage: \d+ of \d+ SDK subpaths, exports and availability flags covered; 4 checks, 3 flows; 0 problems\n$/);
  }, cliTimeoutMs);

  test("rejects missing paths", async () => {
    const result = await cli("e2e/does-not-exist");
    expect(result.status, outcome(result)).toBe(2);
  }, cliTimeoutMs);
});

test("dialog flows declare manual acceptance only for the document picker", () => {
  const flows = collect(path.resolve(import.meta.dirname, "../e2e/flows/dialogs"));
  expect(flows).toHaveLength(7);
  for (const [file] of flows) {
    const flow = checkFlow(readFileSync(file, "utf8"), file);
    expect(flow.diagnostics).toEqual([]);
    expect(flow.value!.header.manual, file).toBe(file.endsWith("/expo-document-picker.yaml") ? "partial" : undefined);
  }
});

test("the release gate blocks the document picker and keeps legacy dialogs non-blocking", () => {
  for (const host of [{ os: "macos-15", arch: "arm64" }, { os: "windows-11", arch: "x64" }] as const) {
    const gate = plan(path.resolve(import.meta.dirname, "../e2e"), host);
    const dialogs = gate.flows.filter(flow => flow.path.startsWith("flows/dialogs/"));
    expect(dialogs).toHaveLength(host.os === "macos-15" ? 6 : 2);
    for (const flow of dialogs) {
      const documentPicker = flow.path === "flows/dialogs/expo-document-picker.yaml";
      expect(flow.blocking, flow.path).toBe(documentPicker);
      expect(flow.manual, flow.path).toBe(documentPicker ? "partial" : false);
    }
    expect(gate.flows.filter(flow => !flow.path.startsWith("flows/dialogs/")).every(flow => flow.blocking)).toBe(true);
  }
});
