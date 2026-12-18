import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { KitchenSinkApp } from "./kitchen-sink.ts";

type Running = { pid: number; ppid: number };
const normalize = (file: string) => file.replace(/^\/private\/var\//, "/var/");

/** Processes whose executable is `executable`, from `ps -axww -o pid=,ppid=,comm=` output. */
function parseProcesses(output: string, executable: string): Running[] {
  return output.split("\n").flatMap(line => {
    const match = line.match(/^\s*(\d+)\s+(\d+)\s+(.+)$/);
    return match && normalize(match[3]) === normalize(executable) ? [{ pid: Number(match[1]), ppid: Number(match[2]) }] : [];
  });
}

function alive(pid: number) {
  try { process.kill(pid, 0); return true; } catch (error) { return (error as NodeJS.ErrnoException).code === "EPERM"; }
}

// A driver-mode launch deliberately disables instance locking and frame restoration.
// Use a private clone and track only its executable, including across posix_spawn.
// LifecycleChecks.tsx pauses at each step until this host writes `<step>.ack`.
export async function checkLifecycle(app: string, timeoutMs: number) {
  const sink = new KitchenSinkApp(app);
  await sink.open();
  try {
    const { executable, directory } = sink.isolatedLaunch();
    const deadline = Date.now() + timeoutMs;
    const file = (name: string) => path.join(directory, name);
    const processes = () => parseProcesses(execFileSync("ps", ["-axww", "-o", "pid=,ppid=,comm="], { encoding: "utf8" }), executable);
    const pids = () => processes().map(item => item.pid);
    let problem: Error | undefined;
    const launch = (...args: string[]) => {
      const child = spawn(executable, args, { stdio: "ignore" });
      child.on("error", error => { problem = error; });
      child.on("exit", (code, signal) => {
        if (code !== 0) problem = new Error(`Kitchen Sink exited with ${signal ?? code}`);
      });
      return child;
    };
    async function until(description: string, ready: () => boolean) {
      for (;;) {
        if (existsSync(file("failure"))) throw new Error(readFileSync(file("failure"), "utf8"));
        if (problem) throw problem;
        if (ready()) return;
        if (Date.now() >= deadline) throw new Error(`Timed out waiting for ${description}`);
        await delay(75);
      }
    }
    const expect = (value: unknown, message: string) => { if (!value) throw new Error(`${message}; running: ${JSON.stringify(processes())}`); };
    /** Waits for the app to reach `step`, checks the processes it is paused with, then lets it continue. */
    async function step(name: string, check: () => void) {
      await until(name, () => existsSync(file(name)));
      check();
      writeFileSync(file(`${name}.ack`), "");
    }
    /** The one process running at a step: the new instance, which must not be any earlier one. */
    const replacement = (earlier: number[], label: string) => {
      const running = pids();
      expect(running.length === 1 && !earlier.includes(running[0]), `${label} is not a single new process`);
      for (const pid of earlier) expect(!alive(pid), `${label}: earlier process ${pid} is still alive`);
      return running[0];
    };
    try {
      const owner = launch("--spark-lifecycle-report", "start");
      let child = 0;
      // The guard holds the quit decision: the relaunched instance exists and waits for the owner to exit.
      await step("vetoing", () => {
        const running = processes();
        const spawned = running.filter(item => item.pid !== owner.pid);
        expect(running.length === 2 && running.some(item => item.pid === owner.pid) && spawned.length === 1 && spawned[0].ppid === owner.pid,
          "Relaunch did not spawn one waiting child of the owner");
        child = spawned[0].pid;
      });
      await step("vetoed", () => {
        expect(!alive(child), `The vetoed relaunch child ${child} is still alive`);
        expect(owner.exitCode === null && alive(owner.pid!), "The owner exited after a veto");
        const running = pids();
        expect(running.length === 1 && running[0] === owner.pid, "Quit veto did not leave the original process alone");
      });
      await until("quit veto", () => existsSync(file("ready")));
      const second = launch("--ks-forward");
      await until("second launch forwarding", () => second.exitCode === 0 && existsSync(file("forwarded")));
      let safe = 0, restored = 0;
      await step("safe", () => {
        expect(owner.exitCode === 0, `The owner did not quit with 0 before the safe instance ran (${owner.exitCode})`);
        safe = replacement([owner.pid!, child, second.pid!], "The safe-mode instance");
      });
      await step("restored", () => { restored = replacement([owner.pid!, child, second.pid!, safe], "The restored instance"); });
      await until("the restored instance to quit", () => !alive(restored) && !pids().length);
      if (existsSync(file("failure"))) throw new Error(readFileSync(file("failure"), "utf8"));
    } finally {
      for (const pid of pids()) process.kill(pid, "SIGKILL");
      for (let i = 0; i < 40 && pids().length; i++) await delay(50);
    }
  } finally { await sink.close(); }
}
