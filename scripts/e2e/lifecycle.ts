import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { KitchenSinkApp } from "./kitchen-sink.ts";

// A driver-mode launch deliberately disables instance locking and frame restoration.
// Use a private clone and track only its executable, including across posix_spawn.
export async function checkLifecycle(app: string, timeoutMs: number) {
  const sink = new KitchenSinkApp(app);
  await sink.open();
  try {
    const { executable, directory } = sink.isolatedLaunch();
    const deadline = Date.now() + timeoutMs;
    const failure = path.join(directory, "failure");
    const processes = () => execFileSync("ps", ["-axww", "-o", "pid=,comm="], { encoding: "utf8" }).split("\n")
      .flatMap(line => {
        const match = line.match(/^\s*(\d+)\s+(.+)$/);
        return match && match[2].replace(/^\/private\/var\//, "/var/") === executable.replace(/^\/private\/var\//, "/var/") ? [Number(match[1])] : [];
      });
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
        if (existsSync(failure)) throw new Error(readFileSync(failure, "utf8"));
        if (problem) throw problem;
        if (ready()) return;
        if (Date.now() >= deadline) throw new Error(`Timed out waiting for ${description}`);
        await delay(75);
      }
    }
    try {
      const owner = launch("--spark-lifecycle-report", "start");
      await until("quit veto", () => existsSync(path.join(directory, "ready")));
      const running = processes();
      if (running.length !== 1 || running[0] !== owner.pid) throw new Error("Quit veto did not leave the original process alone");
      const second = launch("--ks-forward");
      await until("second launch forwarding", () => second.exitCode === 0 && existsSync(path.join(directory, "forwarded")));
      await until("safe relaunch", () => owner.exitCode === 0 && existsSync(path.join(directory, "safe")));
      await until("frame restoration and normal quit", () => existsSync(path.join(directory, "passed")) && !processes().length);
    } finally {
      for (const pid of processes()) process.kill(pid, "SIGKILL");
      for (let i = 0; i < 40 && processes().length; i++) await delay(50);
    }
  } finally { await sink.close(); }
}
