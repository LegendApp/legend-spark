import { useRef, useState } from "react";
import { View } from "react-native";
import { WebView, type WebViewRef } from "@legendapp/spark/webview";
import { Action, Group, Value, useResults } from "./RenderChecksShared";

const BLOCKED = "https://blocked.invalid/";
// The page answers React's postMessage on window or document, whichever the backend dispatches on.
const page = `<html><head><title>Render page</title></head><body><p id="value">initial</p><script>
  function reply(event) { window.ReactNativeWebView.postMessage("pong:" + event.data); }
  window.addEventListener("message", reply); document.addEventListener("message", reply);
</script></body></html>`;
const expected = {
  load: "loaded",
  injectedJavaScript: "injected:Render page",
  injectJavaScript: "dom:3",
  "navigation request": BLOCKED,
  "vetoed navigation stays on the page": "alive:initial",
};

/**
 * A WebView with inline HTML. In order: load, the injected script's message, a script injected from React that edits
 * the DOM, and a page navigation that the navigation policy vetoes. A React button then round-trips a postMessage.
 */
export function WebViewChecks() {
  const ref = useRef<WebViewRef>(null);
  const { record, summary } = useResults(expected, 20000);
  const [last, setLast] = useState("none");
  const [error, setError] = useState("none");
  const onMessage = (data: string) => {
    setLast(data);
    if (data.startsWith("injected:")) {
      record("injectedJavaScript", data);
      ref.current?.injectJavaScript("document.getElementById('value').textContent = String(1 + 2); window.ReactNativeWebView.postMessage('dom:' + document.getElementById('value').textContent); true;");
    } else if (data.startsWith("dom:")) {
      record("injectJavaScript", data);
      ref.current?.injectJavaScript(`document.getElementById('value').textContent = 'initial'; window.location.href = ${JSON.stringify(BLOCKED)}; setTimeout(function () { window.ReactNativeWebView.postMessage('alive:' + document.getElementById('value').textContent); }, 500); true;`);
    } else if (data.startsWith("alive:")) record("vetoed navigation stays on the page", data);
  };
  return <View className="gap-3" testID="render-webview-section">
    <Value testID="render-webview-checks">{summary}</Value>
    <Group title="WebView">
      <WebView ref={ref} testID="render-webview" source={{ html: page }} style={{ height: 120 }}
        injectedJavaScript="window.ReactNativeWebView.postMessage('injected:' + document.title); true;"
        onLoad={() => record("load", "loaded")}
        onMessage={event => onMessage(event.data)}
        onError={event => setError(`${event.type}:${event.message}`)}
        onNavigationRequest={request => {
          if (request.uri !== BLOCKED) return true;
          record("navigation request", request.uri);
          return false;
        }} />
      <Value testID="render-webview-last">{last}</Value>
      <Value testID="render-webview-error">{error}</Value>
      <Action testID="render-webview-send" label="Send ping to page" onPress={() => ref.current?.postMessage("ping")} />
    </Group>
  </View>;
}
