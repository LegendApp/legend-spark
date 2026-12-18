import { useEffect } from "react";
import { Text } from "react-native";
import * as app from "@legendapp/spark/app";
import { getDirectory, writeText } from "@legendapp/spark/files";
import { getWindow, setWindowBounds } from "@legendapp/spark/windows";

const flag = "--spark-lifecycle-report";
const assert = (value: unknown, message: string) => { if (!value) throw new Error(message); };

// Driver mode bypasses both the instance lock and frame persistence. The host launches a
// normal copy with a private identity and watches its own temporary directory across exits.
async function exercise(stage: string) {
  const context = await app.getAppContext();
  if (!context.projectId.startsWith("so.legend.spark.driver.") || context.launch.instance !== "primary") return;
  const directory = await getDirectory("temp");
  const signal = (name: string, body = name) => writeText(`${directory}/${name}`, body);
  try {
    const { relaunched, safeMode } = context.launch;
    await app.finishWindowRestoration();
    const { bounds } = await getWindow("main");
    if (stage === "start") {
      assert(!relaunched && safeMode === null, "Expected a fresh primary instance");
      let calls = 0;
      const veto = await app.beforeQuit(() => { calls++; return false; });
      try {
        const result = await app.relaunch({ arguments: [flag, "vetoed"] });
        assert(!result.quitRequested && result.reason === "vetoed" && calls === 1, "The quit guard did not veto relaunch");
      } finally { await veto.remove(); }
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
      await app.relaunch({ arguments: [flag, "safe", "--spark-safe-mode"] });
    } else if (stage === "safe") {
      assert(relaunched && safeMode === "flag", "Safe relaunch lost its flag");
      assert(bounds.width === 1000 && bounds.height === 700, `Safe mode restored a saved frame: ${JSON.stringify(bounds)}`);
      await signal("safe");
      await app.relaunch({ arguments: [flag, "restored"] });
    } else {
      assert(stage === "restored" && relaunched && safeMode === null, "Unexpected relaunch or retained safe mode");
      assert(bounds.width === 820 && bounds.height === 560, `Lost normal frame: ${JSON.stringify(bounds)}`);
      await signal("passed");
      await app.quit();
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
