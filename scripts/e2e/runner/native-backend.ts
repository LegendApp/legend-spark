// The process-scoped macOS interaction backend: black-box commands (clicks, scrolling, keys, menus, text) served by the
// Spark in-app driver's interaction commands (packages/desktop-app/macos/SparkTestDriver.mm), inside the driven app's
// own process. It posts no OS input, needs no Accessibility or other TCC permission, never activates the app or makes
// a window key, and never tracks a menu on screen. It attaches to a driver backend's session (`e2e:run --native`).
import { formatAccelerator, parseAccelerator, type Accelerator } from "../../../packages/desktop-app/src/contracts/accelerator.ts";
import { DriverError } from "../driver.ts";
import { Failure, type Backend, type CommandContext, type CommandHandler, type Element, type FailureKind, type Session, type Target, type WindowInfo } from "./backend.ts";
import type { DriverBackend } from "./driver-backend.ts";
import { center } from "./selectors.ts";

/** The longest single settle wait, well under the driver's reply limit (as the pointer backend's). */
const SETTLE_SLICE_MS = 5000;
/** Points a `scroll` without `amount` moves. */
export const DEFAULT_SCROLL = 500;
const SHIFT = 1 << 17, OPTION = 1 << 19;
/** NSEventModifierFlags a shortcut compares: Shift, Control, Option, Command and Function. */
const SHORTCUT_MASK = SHIFT | (1 << 18) | OPTION | (1 << 20) | (1 << 23);
const KINDS: Readonly<Record<string, FailureKind>> = {
  E_NOT_FOUND: "not-found", E_NO_WINDOW: "not-found", E_AMBIGUOUS: "ambiguous", E_DISABLED: "assertion",
  E_INVALID_ARGUMENT: "invalid", E_UNSUPPORTED: "unsupported", E_UNKNOWN_COMMAND: "unsupported",
};

type RawElement = Element & { path?: string[] };
type Reply = Record<string, unknown>;
type MenuItem = { title: string; path: string[]; enabled: boolean; hidden: boolean; alternate: boolean; state: "on" | "off" | "mixed"; keyEquivalent: string; modifiers: number; submenu: boolean; alternates: MenuItem[] };

/** `File > Export > PDF…` as titles. */
export const splitMenuPath = (value: unknown) => String(value).split(" > ");
const accelerator = (value: string, what: string): Accelerator => {
  try { return parseAccelerator(value, "macos", { allowUnmodifiedCharacter: true, allowExtendedKeys: true }); }
  catch (error) { throw new Failure("invalid", `${what} ${JSON.stringify(value)}: ${(error as Error).message}`); }
};
const modifierFlags = (modifiers: unknown) => ((modifiers ?? []) as string[]).reduce((flags, name) => flags | accelerator(`${name}+a`, "modifier").modifiers, 0);
/** A menu item's key equivalent as an accelerator: AppKit spells Shift+letter as the uppercase letter. */
export function itemShortcut(item: Pick<MenuItem, "keyEquivalent" | "modifiers">): Accelerator {
  const key = item.keyEquivalent, shifted = key.length === 1 && key !== key.toLowerCase();
  return { key: key.toLowerCase(), modifiers: (item.modifiers & SHORTCUT_MASK) | (shifted ? SHIFT : 0) };
}
const shortcutText = (shortcut: Accelerator) => shortcut.key ? formatAccelerator(shortcut) : "no shortcut";

/**
 * The full text of an element: its own text, or the text of its outermost text-bearing descendants in reading order,
 * one per line.
 */
export function fullText(element: Element, elements: Element[]): string | undefined {
  if (element.text !== undefined) return element.text;
  const byKey = new Map(elements.map(item => [item.key, item]));
  const holders = elements.filter(item => {
    if (item.text === undefined) return false;
    for (let parent = item.parent; parent !== undefined; parent = byKey.get(parent)?.parent) {
      if (parent === element.key) return true;
      if (byKey.get(parent)?.text !== undefined) return false;
    }
    return false;
  }).sort((a, b) => a.frame.y - b.frame.y || a.frame.x - b.frame.x);
  return holders.length ? holders.map(item => item.text).join("\n") : undefined;
}
const LINE_ENDINGS: Readonly<Record<string, RegExp>> = { lf: /\r/, crlf: /\r(?!\n)|(?<!\r)\n/, cr: /\n/ };

export class NativeBackend implements Backend {
  readonly name = "native";
  readonly kind = "black-box";
  readonly platform = "macos";
  readonly matrix: ReadonlySet<string> = new Set();
  /** Menu elements of the last snapshot by key: their path of titles. */
  private menus = new Map<string, string[]>();
  private menuRestore = false;
  readonly commands: Readonly<Record<string, CommandHandler>> = {
    tapOn: (args, context) => this.click(args, context, {}),
    doubleClickOn: (args, context) => this.click(args, context, { clickCount: 2 }),
    tripleClickOn: (args, context) => this.click(args, context, { clickCount: 3 }),
    rightClickOn: (args, context) => this.click(args, context, { button: "right" }),
    scroll: (args, context) => this.scroll(args, context),
    pressKey: args => this.key(String(args.key), "pressKey"),
    shortcut: args => this.key(String(args.keys), "shortcut"),
    assertText: (args, context) => this.assertText(args, context),
    selectMenu: async (args, context) => {
      const path = splitMenuPath(args.path);
      // Wait for the item to exist and validate as enabled, then choose it once.
      await context.eventually(async () => {
        const item = await this.menuItem(path);
        if (item.hidden) throw new Failure("assertion", `${path.join(" > ")} is hidden`);
        if (!item.submenu && !item.enabled) throw new Failure("assertion", `${path.join(" > ")} is disabled`);
      });
      await this.call("menuSelect", { path });
    },
    assertMenuItem: (args, context) => context.eventually(async () => {
      const path = splitMenuPath(args.path), name = path.join(" > "), item = await this.menuItem(path);
      if (args.enabled !== undefined && item.enabled !== args.enabled) throw new Failure("assertion", `${name} is ${item.enabled ? "enabled" : "disabled"}`);
      const checked = item.state === "on";
      if (args.checked !== undefined && (checked !== args.checked || item.state === "mixed")) throw new Failure("assertion", `${name} is ${item.state === "mixed" ? "mixed" : checked ? "checked" : "unchecked"}`);
      if (args.shortcut !== undefined) {
        const expected = accelerator(String(args.shortcut), "shortcut"), actual = itemShortcut(item);
        if (actual.key !== expected.key || actual.modifiers !== expected.modifiers) throw new Failure("assertion", `${name} has ${shortcutText(actual)}, expected ${formatAccelerator(expected)}`);
      }
    }),
    assertMenuAlternate: (args, context) => context.eventually(async () => {
      const path = splitMenuPath(args.path), name = path.join(" > "), item = await this.menuItem(path);
      const primary = itemShortcut(item), modifiers = primary.modifiers | modifierFlags([args.modifier]);
      const alternate = item.alternates.find(candidate => { const shortcut = itemShortcut(candidate); return shortcut.key === primary.key && shortcut.modifiers === modifiers; });
      const listed = item.alternates.map(candidate => `${JSON.stringify(candidate.title)} (${shortcutText(itemShortcut(candidate))})`).join(", ") || "none";
      if (!alternate) throw new Failure("assertion", `${name} has no alternate for ${args.modifier} (alternates: ${listed})`);
      if (alternate.hidden) throw new Failure("assertion", `${name}'s ${args.modifier} alternate ${JSON.stringify(alternate.title)} is hidden`);
      if (alternate.title !== args.becomes) throw new Failure("assertion", `${name} becomes ${JSON.stringify(alternate.title)} with ${args.modifier}, expected ${JSON.stringify(args.becomes)}`);
    }),
    searchHelpMenu: async (args, context) => {
      // Help search opens the Help menu; searching again with the same menu open changes nothing, so the wait may repeat it.
      this.closeMenusOnExit(context);
      await context.eventually(async () => {
        const { results } = await this.call("helpSearch", { query: String(args.query) }) as { results: string[][] };
        const found = results.map(result => result.join(" > "));
        if (args.expectItem !== undefined && !found.includes(String(args.expectItem)))
          throw new Failure("assertion", `Help search for ${JSON.stringify(args.query)} lists ${found.length ? found.map(item => JSON.stringify(item)).join(", ") : "nothing"}, not ${JSON.stringify(args.expectItem)}`);
      });
    },
  };

  constructor(private readonly driver: DriverBackend) {}

  async start(_session: Session) {
    if (process.platform !== "darwin") throw new Failure("unsupported", "native interaction is available on macOS only");
    this.menus = new Map();
    this.menuRestore = false;
  }
  async stop() {}

  async elements(): Promise<Element[]> { return (await this.snapshot()).elements; }
  async windows(): Promise<WindowInfo[]> { return (await this.snapshot()).windows; }

  private async snapshot() {
    const reply = await this.call("elements") as { windows: Array<WindowInfo & { visible?: boolean }>; elements: RawElement[] };
    const menus = new Map<string, string[]>();
    const elements = reply.elements.map(({ path, ...element }) => {
      if (path) menus.set(element.key, path);
      return element;
    });
    this.menus = menus;
    return { elements, windows: reply.windows.map(({ visible: _visible, ...window }) => window) };
  }

  /** A driver interaction command; driver error codes become flow failure kinds. */
  private async call(command: string, fields: Reply = {}, limitMs?: number): Promise<Reply> {
    try { return await this.driver.interact(command, fields, limitMs); } catch (error) {
      if (!(error instanceof DriverError)) throw error;
      if (error.code === "E_UNKNOWN_COMMAND") throw new Failure("unsupported", `the app's test driver has no ${command} command; rebuild the app with the current SparkTestDriver.mm`);
      throw new Failure(KINDS[error.code] ?? "error", error.message);
    }
  }
  private async menuItem(path: string[]) { return await this.call("menuItem", { path }) as unknown as MenuItem; }
  /** Menus a flow opened close when it exits, also on failure. */
  private closeMenusOnExit(context: CommandContext) {
    if (this.menuRestore) return;
    this.menuRestore = true;
    context.onRestore("open menus", async () => {
      this.menuRestore = false;
      if (this.driver.running) await this.call("menuClose");
    });
  }

  /**
   * A click. A menu bar item, or a menu item with a submenu, opens its menu; another menu item is chosen. Any other
   * target is first scrolled into view in its scroll views (as AppKit's scroll-to-visible accessibility action does),
   * then clicked once mounted UI updates settle (gesture recognizers attach after their views mount), at its
   * re-resolved point. Every wait shares the step's timeout; a screen that keeps mounting is clicked once it is spent.
   */
  private async click(args: Record<string, unknown>, context: CommandContext, options: { clickCount?: number; button?: "right" }) {
    const until = Date.now() + context.timeoutMs, remaining = () => Math.max(0, until - Date.now());
    let target: Target = await context.target();
    const path = this.menus.get(target.element.key);
    if (path) {
      if (options.clickCount || options.button || (args.modifiers as string[] | undefined)?.length) throw new Failure("unsupported", "menu items take a plain tapOn");
      if (target.element.role === "menuBarItem" || (await this.menuItem(path)).submenu) {
        this.closeMenusOnExit(context);
        await this.call("menuOpen", { path });
      } else await this.call("menuSelect", { path });
      return;
    }
    // A window-relative point has no view to reveal.
    if (target.element.key.startsWith("view:")) await this.call("reveal", { window: target.element.window, key: target.element.key });
    const settleMs = Math.min(remaining(), SETTLE_SLICE_MS);
    await this.call("settle", { timeoutMs: settleMs }, settleMs + 10000);
    target = await context.target(remaining());
    await this.call("press", { window: target.element.window, ...target.point, modifiers: modifierFlags(args.modifiers), ...options });
  }

  private async scroll(args: Record<string, unknown>, context: CommandContext) {
    if (args.momentum === true) throw new Failure("unsupported", "backend native scrolls without momentum");
    let window: string, point: { x: number; y: number };
    if (args.on === undefined) {
      const main = await context.window("main");
      window = main.id;
      point = center(main.frame);
    } else ({ element: { window }, point } = await context.resolve(args.on));
    const amount = args.amount === undefined ? DEFAULT_SCROLL : Number(args.amount);
    const [dx, dy] = { down: [0, -amount], up: [0, amount], right: [-amount, 0], left: [amount, 0] }[(args.direction ?? "down") as "down"]!;
    await this.call("scroll", { window, ...point, dx, dy });
  }

  private async key(value: string, command: string) {
    const { key, modifiers } = accelerator(value, command);
    if (key.length !== 1) throw new Failure("unsupported", `${command} ${value} has no key event (media keys are system-wide)`);
    await this.call("key", { key, modifiers });
  }

  private assertText(args: Record<string, unknown>, context: CommandContext) {
    const id = String(args.id), equals = String(args.equals), lineEndings = args.lineEndings as string | undefined;
    return context.eventually(async () => {
      const elements = await this.elements(), matches = elements.filter(element => element.id === id);
      if (matches.length !== 1) throw new Failure(matches.length ? "ambiguous" : "not-found", `id ${id} matches ${matches.length} elements; assertText needs one`, { matches: matches.map(({ key: _key, parent: _parent, ...rest }) => rest) });
      const text = fullText(matches[0]!, elements);
      if (text === undefined) throw new Failure("assertion", `${id} has no text`);
      if (text !== equals) throw new Failure("assertion", `${id} is ${JSON.stringify(text)}, expected ${JSON.stringify(equals)}`);
      if (lineEndings && LINE_ENDINGS[lineEndings]!.test(text)) throw new Failure("assertion", `${id} has line endings other than ${lineEndings}`);
    });
  }
}
