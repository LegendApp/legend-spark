import { ActionButton } from "./ActionButton";
import { EventResults, useEventResults } from "./EventResults";
import React, { useEffect, useRef, useState } from "react";
import { Platform, Text, View } from "react-native";
import * as notifications from "@legendapp/spark/notifications";
import { createTray } from "@legendapp/spark/tray";
import { showWindow } from "@legendapp/spark/windows";
import { UpdatesScreen } from "./UpdatesScreen";

export function Integrations({ report }: { report: (value: unknown) => void }) {
  const [permission, setPermission] = useState<string>("Loading…");
  const [trayActive, setTrayActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const tray = useRef<Awaited<ReturnType<typeof createTray>> | undefined>(undefined);
  const mounted = useRef(false);
  const [notificationEvents, reportNotification] = useEventResults(report);
  const [trayEvents, reportTray] = useEventResults(report);
  useEffect(() => {
    mounted.current = true;
    let response: { remove(): void } | undefined;
    let disposed = false;
    void notifications.getNotificationPermission().then(value => { if (!disposed) setPermission(value.status); }).catch(reportNotification);
    void notifications.onNotificationResponse(reportNotification).then(value => { if (disposed) value.remove(); else response = value; }).catch(reportNotification);
    return () => { disposed = true; mounted.current = false; response?.remove(); void tray.current?.remove().catch(reportTray); tray.current = undefined; };
  }, [reportNotification, reportTray]);
  async function act(fn: () => Promise<unknown>) { try { const result = await fn(); if (result !== undefined) report(result); return result; } catch (error) { report(String(error)); throw error; } }
  async function toggleTray() {
    setBusy(true);
    try {
      if (tray.current) { await tray.current.remove(); tray.current = undefined; if (mounted.current) setTrayActive(false); }
      else {
        const item = await createTray({ id: "kitchen", title: "Kitchen Sink", ...(Platform.OS === "macos" ? { macos: { symbol: "cup.and.saucer" } } : {}), tooltip: "Desktop Kitchen Sink", menu: [
          { type: "action", id: "open", label: "Show kitchen sink" }, { type: "separator" }, { type: "checkbox", id: "checked", label: "Checked item", checked: true }, { type: "action", id: "disabled", label: "Disabled item", disabled: true },
        ], onAction: event => { reportTray(event); if (event.type === "action" && event.itemId === "open") void showWindow("main", { activate: true }).catch(reportTray); } });
        if (!mounted.current) await item.remove(); else { tray.current = item; setTrayActive(true); }
      }
    } finally { if (mounted.current) setBusy(false); }
  }
  return <View style={{ gap: 18 }}>
    <Text style={{ fontSize: 18, fontWeight: "600" }} className="text-foreground">Notifications</Text>
    <Text className="text-muted">Permission: {permission}. The prebuilt runtime shares its host’s notification permission.</Text>
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
      <ActionButton testID="infra-desktop-checks-notification-permission" onPress={() => act(async () => setPermission((await notifications.requestNotificationPermission()).status))}>Enable notifications</ActionButton>
      <ActionButton testID="infra-desktop-checks-notification-send" onPress={() => act(async () => { await notifications.showNotification({ id: "kitchen-demo", content: { title: "Hello from the kitchen sink", body: "Click to exercise notification responses.", data: { screen: "kitchen" } } }); reportNotification("Notification submitted; waiting for a response."); return "Notification submitted."; })}>Send test notification</ActionButton>
      <ActionButton testID="infra-desktop-checks-notification-dismiss" onPress={() => act(() => notifications.dismissNotification("kitchen-demo"))}>Dismiss test notification</ActionButton>
      <ActionButton testID="infra-desktop-checks-notification-clear" onPress={() => act(async () => {
        await notifications.cancelAllNotifications();
        await notifications.dismissAllNotifications();
        return { pending: await notifications.getPendingNotifications(), delivered: await notifications.getDeliveredNotifications() };
      })}>Clear project notifications</ActionButton>
    </View>
    <EventResults entries={notificationEvents} empty="Send a test notification and click it to see its response here." testID="notification-events" />
    <Text style={{ fontSize: 18, fontWeight: "600" }} className="text-foreground">Menu bar</Text>
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
      <ActionButton disabled={busy} onPress={() => act(toggleTray)}>{trayActive ? "Remove menu-bar item" : "Create menu-bar item"}</ActionButton>
      <ActionButton disabled={!trayActive || busy} onPress={() => act(async () => { await tray.current?.update({ title: "Hello" }); })}>Update menu-bar title</ActionButton>
    </View>
    <EventResults entries={trayEvents} empty="Create the menu-bar item, then choose an item from its menu." testID="tray-events" />
    <UpdatesScreen report={report} />
  </View>;
}
