import { useState } from "react";
import { Text, View } from "react-native";
import { getAppContext } from "@legendapp/spark/app";
import { createDocumentTransitionGuard, getLaunchDocumentPath, useDocumentAppController, useWatchedDocumentReload } from "@legendapp/spark/app/documents";
import { useCustomizeState } from "@legendapp/spark/customize";
import { getDirectory, readText, writeText } from "@legendapp/spark/files";
import { Button } from "@legendapp/spark/ui";
import { usePrimaryWindowLifecycle, useWindowId, withWindowProvider } from "@legendapp/spark/windows";

const menus = [] as const;
function DocumentProbe() {
  const windowId = useWindowId();
  const [path, setPath] = useState<string>();
  const [opened, setOpened] = useState(false);
  const [error, setError] = useState<string>();
  const [contents, setContents] = useState<string>();
  const reportError = (error: unknown) => setError(String(error));
  const customize = useCustomizeState();
  usePrimaryWindowLifecycle({ windowId, onInitialOpen: () => setOpened(true), onError: reportError });
  const document = useDocumentAppController({
    windowId, ownerId: "gate-documents", menus, reportError,
    launchArguments: ["--ignore", "sample.txt"],
    async onInitialOpen(launchArguments, controller) {
      if ((await getAppContext()).launch.instance !== "test-driver") throw new Error("Expected a test driver launch");
      const name = getLaunchDocumentPath({ launchArguments, isDocumentPath: value => value.endsWith(".txt") });
      if (name !== "sample.txt") throw new Error("Incorrect initial document");
      const file = `${await getDirectory("temp")}/${name}`;
      const transition = createDocumentTransitionGuard();
      await transition(async () => false, () => { throw new Error("Vetoed transition ran"); });
      await transition(async () => true, async () => {
        await writeText(file, "initial");
        controller.setDocumentWindowOpen(true);
        setPath(file);
      });
    },
  });
  useWatchedDocumentReload({
    path, onError: reportError,
    async onReload() { setContents(await readText(path!)); },
  });
  if (error || document.status === "error" || customize.status === "error") {
    return <Text>{error ?? String(document.status === "error" ? document.error : customize.status === "error" && customize.error)}</Text>;
  }
  const ready = opened && windowId === "main" && document.status === "ready" && document.controller.isDocumentWindowOpen()
    && customize.status === "ready" && !customize.state.enabled;
  return <View style={{ padding: 24 }}>
    {ready && path && <Button testID="infra-document-write" onPress={() => void writeText(path, "changed").catch(reportError)}>Edit document on disk</Button>}
    <Text testID="infra-document-contents">{contents ?? "waiting"}</Text>
  </View>;
}

export const DocumentChecks = withWindowProvider(DocumentProbe, "main");
