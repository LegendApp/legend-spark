import { useEffect } from "react";
import { Text } from "react-native";
import * as app from "@legendapp/spark/app";
import { exists, getDirectory, writeText } from "@legendapp/spark/files";
import { getWindow, setWindowBounds } from "@legendapp/spark/windows";

const flag = "--spark-lifecycle-report";
const SAFE_MODE = "--spark-safe-mode";
const assert = (value: unknown, message: string) => { if (!value) throw new Error(message); };
const same = (actual: readonly string[], expected: readonly string[]) => actual.length === expected.length && actual.every((item, index) => item === expected[index]);

// Driver mode bypasses both the instance lock and frame persistence. The host launches a
// normal copy with a private identity and watches its own temporary directory across exits.
// At each named step the app writes a file and waits for the host's `.ack` file, so the host
// can inspect the real processes (scripts/e2e/lifecycle.ts) before the app moves on.
async function exercise(stage: string) {
  const context = await app.getAppContext();
  if (!context.projectId.startsWith("so.legend.spark.driver.") || context.launch.instance !== "primary") return;
  const directory = await getDirectory("temp");
  const signal = (name: string, body = name) => writeText(`${directory}/${name}`, body);
  const acknowledged = async (name: string) => {
    for (const deadline = Date.now() + 20000; !(await exists(`${directory}/${name}.ack`));) {
      if (Date.now() >= deadline) throw new Error(`The host did not acknowledge ${name}`);
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  };
  const step = async (name: string) => { await signal(name); await acknowledged(name); };
  try {
    const { relaunched, safeMode } = context.launch;
    const args = context.launchArguments.slice(1);
    await app.finishWindowRestoration();
    const { bounds } = await getWindow("main");
    if (stage === "start") {
      assert(!relaunched && safeMode === null && same(args, [flag, "start"]), `Expected a fresh primary instance: ${JSON.stringify(context.launch)} ${JSON.stringify(args)}`);
      // The guard holds the decision until the host has seen the spawned replacement waiting.
      let calls = 0, observed = false;
      const veto = await app.beforeQuit(async () => { calls++; await step("vetoing"); observed = true; return false; });
      try {
        const result = await app.relaunch({ arguments: [flag, "vetoed"] });
        assert(!result.quitRequested && result.reason === "vetoed" && calls === 1 && observed, `The quit guard did not veto relaunch: ${JSON.stringify(result)}, ${calls} calls`);
      } finally { await veto.remove(); }
      const after = await app.getAppContext();
      assert(!after.launch.relaunched && after.launch.instance === "primary", "A vetoed relaunch changed this instance");
      await step("vetoed");
      await setWindowBounds("main", { ...bounds, width: 820, height: 560 });
      const forwarded = new Promise<void>((resolve, reject) => {
        const listener = app.addAppListener("secondInstance", event => {
          listener.remove();
          if (event.arguments.slice(1).join() === "--ks-forward" && event.workingDirectory.length) resolve();
          else reject(new Error("Wrong second-instance arguments"));
        });
      });
      await signal("ready");
      await forwarded;
      await signal("forwarded");
      // With the guard removed, this quit is approved and the replacement takes the lock.
      const result = await app.relaunch({ arguments: [flag, "safe", SAFE_MODE] });
      assert(result.quitRequested, `Relaunch did not quit: ${JSON.stringify(result)}`);
    } else if (stage === "safe" && safeMode === "flag") {
      assert(relaunched && same(args, [flag, "safe", SAFE_MODE]), `Safe relaunch lost its flag or arguments: ${JSON.stringify(args)}`);
      assert(bounds.width === 1000 && bounds.height === 700, `Safe mode restored a saved frame: ${JSON.stringify(bounds)}`);
      await step("safe");
      // Without arguments, relaunch reuses this launch's arguments except the safe-mode flag.
      const result = await app.relaunch();
      assert(result.quitRequested, `Relaunch did not quit: ${JSON.stringify(result)}`);
    } else {
      assert(stage === "safe" && relaunched && safeMode === null, `Unexpected relaunch or retained safe mode: ${JSON.stringify(context.launch)}`);
      assert(same(args, [flag, "safe"]), `A default relaunch kept the wrong arguments: ${JSON.stringify(args)}`);
      assert(bounds.width === 820 && bounds.height === 560, `Lost normal frame: ${JSON.stringify(bounds)}`);
      await step("restored");
      const result = await app.quit();
      assert(result.quitRequested, `Quit was refused: ${JSON.stringify(result)}`);
    }
  } catch (error) {
    await signal("failure", String(error));
    await app.quit();
  }
}

export function LifecycleChecks({ stage }: { stage: string }) {
  useEffect(() => {
    const timer = setTimeout(() => void exercise(stage), 0);
    return () => clearTimeout(timer);
  }, [stage]);
  return <Text>Kitchen Sink lifecycle test — {stage}</Text>;
}
