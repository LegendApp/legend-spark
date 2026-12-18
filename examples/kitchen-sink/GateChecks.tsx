import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { getAppContext } from "@legendapp/spark/app";
import { runChecks } from "./checks";
import { runExpansionChecks } from "./expansion-checks";
import { runFileStreamChecks } from "./file-stream-checks";

type Check = (name: string, action: () => Promise<void>) => Promise<void>;

async function runSuite(suite: string, progress: (name: string) => void) {
  const { launch } = await getAppContext();
  if (launch.instance !== "test-driver") throw new Error("SDK checks require an isolated driver session");
  const failures: string[] = [];
  let count = 0;
  const check: Check = async (name, action) => {
    progress(name);
    try { await action(); }
    catch (error) { failures.push(`${name}: ${error}`); }
    count++;
  };
  switch (suite) {
    case "availability": await check("macOS capabilities", require("./gate-availability").checkAvailability); break;
    case "core":
      await runChecks(result => {
        progress(result.name);
        if (!result.passed) failures.push(`${result.name}: ${result.error}`);
        count++;
      });
      break;
    case "desktop": await runExpansionChecks(check); break;
    case "files": await runFileStreamChecks(check); break;
    case "macos": await require("./gate-contracts.macos").runMacChecks(check); break;
    default: throw new Error(`Unknown SDK suite ${suite}`);
  }
  if (!count || failures.length) throw new Error(failures.join("\n") || "Empty SDK suite");
  return count;
}

export function GateChecks({ suite }: { suite: string }) {
  const [status, setStatus] = useState("running");
  const [message, setMessage] = useState(suite);
  useEffect(() => {
    const timer = setTimeout(() => {
      void runSuite(suite, setMessage).then(count => {
        setMessage(`${count} checks passed`);
        setStatus("passed");
      }, error => {
        console.error(error);
        setMessage(String(error));
        setStatus("failed");
      });
    }, 0);
    return () => clearTimeout(timer);
  }, [suite]);
  return <View collapsable={false} testID={`infra-${suite}-${status === "running" ? "running" : "finished"}`}>
    <Text style={{ color: "black", backgroundColor: "white", padding: 20 }} testID={`infra-${suite}-${status}`}>{message}</Text>
  </View>;
}
