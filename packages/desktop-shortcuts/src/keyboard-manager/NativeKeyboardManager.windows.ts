import type { AsyncRegistration } from "@legendapp/spark-desktop-app/src/contracts";
import { addKeyboardListener, claimKeys, getShellAvailability, type KeyboardEvent, type KeyClaim } from "@legendapp/spark-windows-shell";
import { DeviceEventEmitter } from "react-native";
import { KeyCodes } from "./codes";
import type { KeyboardConsumptionRule } from "./index";
import type { Spec } from "./NativeKeyboardManager";

const owners = new Map<string, { claim: KeyClaim; rules: readonly KeyboardConsumptionRule[] }>();
/** The keys that are down and were consumed, and whether for a capture. Their release is reported as consumed too. */
const held = new Map<number, boolean>();
let listeners: AsyncRegistration[] = [];

/** A consumed key has the spelling and modifiers of the rule it matched, which can also be a menu's. */
function matches({ key, modifiers, windowId }: KeyboardEvent, rule: KeyboardConsumptionRule) {
  if (rule.windowIds && !(windowId && rule.windowIds.includes(windowId)) || windowId && rule.excludedWindowIds?.includes(windowId)) return false;
  const active = rule.modifiers & KeyCodes.MODIFIER_CAPS_LOCK ? modifiers : modifiers & ~KeyCodes.MODIFIER_CAPS_LOCK;
  return key.toLowerCase() === rule.key.toLowerCase() && (rule.allowExtraModifiers ? (active & rule.modifiers) === rule.modifiers : active === rule.modifiers);
}
const takes = (event: KeyboardEvent) => [...owners.values()].some(({ rules }) => rules.some(rule => matches(event, rule)));

function down(event: KeyboardEvent) {
  const consumed = event.captured || event.consumed && takes(event);
  if (consumed) held.set(event.keyCode, event.captured || held.get(event.keyCode) === true);
  DeviceEventEmitter.emit("onKeyDown", { ...event, consumed });
}
function up(event: KeyboardEvent) {
  const captured = held.get(event.keyCode);
  held.delete(event.keyCode);
  DeviceEventEmitter.emit("onKeyUp", { ...event, captured: captured === true, consumed: captured !== undefined });
}

async function setRules(ownerId: string, rules: readonly KeyboardConsumptionRule[], capture: boolean) {
  const owner = owners.get(ownerId);
  if (!rules.length && !capture) {
    await owner?.claim.remove();
    owners.delete(ownerId);
  } else if (owner) {
    await owner.claim.update(rules);
    owner.rules = rules;
  } else owners.set(ownerId, { claim: await claimKeys(rules, { capture, dispatch: takes, order: "listeners" }), rules });
}
let updates: Promise<unknown> = Promise.resolve();
const native: Spec = {
  async startMonitoringKeyboard() {
    listeners = [await addKeyboardListener("down", down), await addKeyboardListener("up", up)];
    return true;
  },
  async stopMonitoringKeyboard() {
    for (const listener of listeners.splice(0)) await listener.remove();
    held.clear();
    return true;
  },
  async setConsumption(ownerId, rulesJson, capture) {
    const update = updates.then(() => setRules(ownerId, JSON.parse(rulesJson), capture));
    updates = update.catch(() => {});
    await update;
    return true;
  },
  addListener() {}, removeListeners() {},
};
export default getShellAvailability().available ? native : null;
