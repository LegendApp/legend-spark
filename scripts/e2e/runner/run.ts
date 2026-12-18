// `bun run e2e:run <flow|dir>… [--backend name[,name]] [--native | --pointer] [--gui] [--agent] [--report dir] [--app path]`
import { existsSync, mkdirSync, mkdtempSync, statSync } from "node:fs";
import path from "node:path";
import { collect } from "../files.ts";
import { KitchenSinkApp } from "../kitchen-sink.ts";
import type { Artifact, Backend, BackendFactory } from "./backend.ts";
import { DialogBackend } from "./dialog-backend.ts";
import { DriverBackend } from "./driver-backend.ts";
import { NativeBackend } from "./native-backend.ts";
import { PointerBackend } from "./pointer-backend.ts";
import { realClock, runFlows, type Clock, type FailureReport, type FlowResult, type RunEvent, type RunOptions } from "./executor.ts";
import { buildReport, failureText, manualText, writeReports, type RunReport } from "./report.ts";

const repo = path.resolve(import.meta.dirname, "../../..");

/**
 * Production backends by `--backend` name. `driver` is the Spark in-app driver (docs/e2e-flows.md#the-driver-backend);
 * `--native` attaches process-scoped native interaction to that driver's session (attachNative), and `--pointer` OS mouse
 * input; a full AX backend is separate (#50).
 */
export const BACKENDS: Readonly<Record<string, BackendFactory>> = {
  driver: ({ app, exact }) => new DriverBackend(new KitchenSinkApp(app, exact)),
};
export const NO_BACKENDS = "no backends are registered";

/**
 * Adds the process-scoped native interaction backend (scripts/e2e/runner/native-backend.ts) to a driver backend's
 * session: black-box commands inside the driven app, with no OS input or permission. Without a driver backend
 * (another platform), the backends are returned unchanged.
 */
export function attachNative(backends: Backend[]): Backend[] {
  const driver = backends.find(backend => backend instanceof DriverBackend);
  return driver instanceof DriverBackend ? [...backends, new NativeBackend(driver)] : backends;
}

export type RunIO = { backends: Readonly<Record<string, BackendFactory>>; stdout(line: string): void; stderr(line: string): void; clock?: Clock; signal?: AbortSignal };
const USAGE = "usage: bun run e2e:run [flow|dir…] [--backend name[,name…]] [--native | --pointer] [--gui] [--agent] [--report dir] [--app path]";

function parse(args: string[]) {
  const options = { targets: [] as string[], backends: [] as string[], pointer: false, native: false, gui: false, agent: false, report: undefined as string | undefined, app: undefined as string | undefined };
  for (let index = 0; index < args.length; index++) {
    const [flag, inline] = args[index]!.startsWith("--") ? args[index]!.split(/=(.*)/s, 2) as [string, string | undefined] : [undefined, undefined];
    const value = () => {
      const next = inline ?? args[++index];
      if (next === undefined || next.startsWith("--")) throw new Error(`${flag} needs a value`);
      return next;
    };
    if (flag === undefined) options.targets.push(args[index]!);
    else if (flag === "--agent" && inline === undefined) options.agent = true;
    else if (flag === "--pointer" && inline === undefined) options.pointer = true;
    else if (flag === "--gui" && inline === undefined) options.gui = true;
    else if (flag === "--native" && inline === undefined) options.native = true;
    else if (flag === "--backend") options.backends.push(...value().split(",").filter(Boolean));
    else if (flag === "--report") options.report = value();
    else if (flag === "--app") options.app = value();
    else throw new Error(`unknown option ${args[index]}`);
  }
  return options;
}

/** Paths as given in agent mode: absolute, so an agent can open them directly. */
function agentFailure(failure: FailureReport) {
  const at = (location: FailureReport["location"]) => `${location.file}:${location.line}:${location.column}`;
  return { ...failure, location: at(failure.location), stack: failure.stack.map(at), artifacts: failure.artifacts.map(absolute) };
}
const absolute = (artifact: Artifact) => ({ ...artifact, path: path.resolve(artifact.path) });

/** Prints run events: one PASS/FAIL/SKIP line per flow, or JSON lines in agent mode. */
export function printer(io: Pick<RunIO, "stdout">, agent: boolean) {
  const line = (event: object) => io.stdout(JSON.stringify(event));
  return (event: RunEvent) => {
    if (event.event === "flow-start") { if (agent) line(event); return; }
    const { steps: _steps, ...result }: FlowResult = event.result;
    if (agent) return line({
      event: "flow-end", ...result, artifacts: result.artifacts.map(absolute), manual: result.manual.map(step => ({ ...step, artifacts: step.artifacts.map(absolute) })),
      ...(result.failure ? { failure: agentFailure(result.failure) } : {}),
    });
    const status = { passed: "PASS", failed: "FAIL", skipped: "SKIP" }[result.status];
    io.stdout(`${status} ${result.id} (${result.durationMs}ms)${result.skipReason ? `: ${result.skipReason}` : ""}`);
    for (const step of result.manual) io.stdout(`  ${manualText(step)}`);
    if (result.failure) io.stdout(failureText(result.failure).replace(/^/gm, "  "));
    for (const error of result.errors) io.stdout(`  also: ${error}`);
  };
}

/** Runs flow files and writes report.json, junit.xml and index.html into `runDir`. The release gate runs flows through this too. */
export async function runSuite(files: string[], options: RunOptions & { gui?: boolean }): Promise<{ report: RunReport; reports: ReturnType<typeof writeReports> }> {
  mkdirSync(options.runDir, { recursive: true });
  const startedAt = new Date(), clock = options.clock ?? realClock, began = clock.now();
  const backends = [...options.backends];
  const dialogs = options.gui && options.app ? (tmp: string) => {
    const backend = new DialogBackend(path.resolve(options.app!), tmp);
    if (!backends.some(other => other.name === backend.name)) backends.push(backend);
    return backend;
  } : undefined;
  const results = await runFlows(files, { ...options, dialogs });
  const report = buildReport(results, { startedAt, durationMs: clock.now() - began, backends, runDir: options.runDir, interrupted: !!options.signal?.aborted });
  return { report, reports: writeReports(report, options.runDir) };
}

/** Runs the `run` subcommand; returns the exit code: 0 when every flow passed or was skipped, 1 on failures, 2 on usage errors. */
export async function runCommand(args: string[], io: RunIO): Promise<number> {
  let options: ReturnType<typeof parse>;
  try { options = parse(args); } catch (error) { io.stderr(`${(error as Error).message}\n${USAGE}`); return 2; }
  if (options.gui && (!options.app || process.platform !== "darwin" || options.pointer)) {
    io.stderr("--gui requires a macOS Release --app and cannot be combined with --pointer");
    return 2;
  }
  const names = options.backends.length ? options.backends : Object.keys(io.backends);
  if (!names.length) { io.stderr(NO_BACKENDS); return 2; }
  const unknown = names.filter(name => !Object.hasOwn(io.backends, name));
  if (unknown.length) { io.stderr(`unknown backend ${unknown.join(", ")} (available: ${Object.keys(io.backends).join(", ") || "none"})`); return 2; }
  let backends: Backend[] = names.map(name => io.backends[name]!({ app: options.app && path.resolve(options.app) }));
  if (options.pointer && options.native) { io.stderr(`--native and --pointer both click; choose one\n${USAGE}`); return 2; }
  if (options.native) {
    if (!backends.some(backend => backend instanceof DriverBackend)) { io.stderr("--native requires the driver backend"); return 2; }
    backends = attachNative(backends);
  }
  if (options.pointer) {
    const driver = backends.find(backend => backend instanceof DriverBackend);
    if (!(driver instanceof DriverBackend)) { io.stderr("--pointer requires the driver backend"); return 2; }
    backends.push(new PointerBackend(driver));
  }
  const platforms = new Set(backends.map(backend => backend.platform));
  if (platforms.size > 1) { io.stderr(`backends target different platforms: ${[...platforms].join(", ")}`); return 2; }

  const targets = (options.targets.length ? options.targets : [path.join(repo, "e2e")]).map(target => path.resolve(target));
  const missing = targets.filter(target => !existsSync(target));
  if (missing.length) { io.stderr(`not found: ${missing.join(", ")}`); return 2; }
  const notFlows = targets.filter(target => !statSync(target).isDirectory()).flatMap(collect).filter(([, kind]) => kind !== "flow");
  if (notFlows.length) { io.stderr(`not a flow: ${notFlows.map(([file, kind]) => `${path.relative(process.cwd(), file)} (${kind})`).join(", ")}`); return 2; }
  const files = targets.flatMap(collect).filter(([, kind]) => kind === "flow").map(([file]) => file);
  if (!files.length) { io.stderr(`no flows under ${targets.map(target => path.relative(process.cwd(), target) || ".").join(", ")}`); return 2; }

  const defaultReports = path.join(repo, "artifacts/e2e");
  if (!options.report) mkdirSync(defaultReports, { recursive: true });
  const runDir = options.report ? path.resolve(options.report) : mkdtempSync(path.join(defaultReports, `run-${new Date().toISOString().replace(/[:.]/g, "-")}-`));
  if (options.agent) io.stdout(JSON.stringify({ event: "run-start", runDir, platform: backends[0]!.platform, backends: backends.map(({ name, kind }) => ({ name, kind })), files: files.length }));
  const { report, reports } = await runSuite(files, { gui: options.gui, backends, runDir, app: options.app && path.resolve(options.app), clock: io.clock, signal: io.signal, onEvent: printer(io, options.agent) });
  const { summary } = report;
  if (options.agent) io.stdout(JSON.stringify({ event: "run-end", summary, interrupted: report.interrupted, reports }));
  else io.stdout(`${summary.passed} passed, ${summary.failed} failed, ${summary.skipped} skipped${report.interrupted ? " (interrupted)" : ""}. Report: ${path.relative(process.cwd(), reports.html)}`);
  return summary.failed ? 1 : 0;
}
