import { setKeyFocus } from "../native/shell";

/**
 * A control that needs some keys for itself while it has the keyboard, even where they are an app's shortcuts. `text` is one
 * line and leaves Up, Down, Enter and Escape to the app, whose search results use them. `paragraphs` keeps those too, except
 * Escape. A `slider` keeps the arrow keys, Home and End. A `button` and `choices`, which the arrow keys go through, only keep
 * theirs once Tab or an arrow key was used, so that after a click they are still the app's. The keys are in `KeyMatch.h`.
 */
export type KeyFocus = "text" | "paragraphs" | "button" | "choices" | "slider";
interface Focused { owner?: object; kind?: KeyFocus; dialogs: number }

const windows = new Map<string, Focused>();
let latest: unknown;

function change(windowId: string, update: Partial<Focused>) {
  const previous = windows.get(windowId) ?? { dialogs: 0 };
  const next = { ...previous, ...update };
  if (next.owner || next.dialogs) windows.set(windowId, next); else windows.delete(windowId);
  const name = ({ dialogs, kind }: Focused) => (dialogs ? "dialog" : kind ?? "other");
  if (name(previous) !== name(next)) setKeyFocus(windowId, name(next));
}

/** The event also reaches the controls around the one that got the keyboard, which it does not concern. React uses `event` itself again. */
export function takeKeys(windowId: string, owner: object, kind: KeyFocus, event: { nativeEvent: unknown }) {
  if (event.nativeEvent === latest) return;
  latest = event.nativeEvent;
  change(windowId, { kind, owner });
}
export function releaseKeys(windowId: string, owner: object) {
  if (windows.get(windowId)?.owner === owner) change(windowId, { kind: undefined, owner: undefined });
}
/** For a dialog, which keeps every key from the window under it. */
export function holdKeys(windowId: string) {
  const add = (count: number) => change(windowId, { dialogs: (windows.get(windowId)?.dialogs ?? 0) + count });
  add(1);
  return () => add(-1);
}
