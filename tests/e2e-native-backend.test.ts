import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { DriverError } from "../scripts/e2e/driver.ts";
import type { Element } from "../scripts/e2e/runner/backend.ts";
import { DriverBackend } from "../scripts/e2e/runner/driver-backend.ts";
import { runFlows } from "../scripts/e2e/runner/executor.ts";
import { fullText, itemShortcut, NativeBackend } from "../scripts/e2e/runner/native-backend.ts";
import { runCommand } from "../scripts/e2e/runner/run.ts";
import { FakeApp, type Interact } from "./e2e-driver-fake.ts";
import { VirtualClock } from "./e2e-runner-backend.ts";

const HEADER = "appId: so.legend.spark.examples.kitchensink\nname: Native flow\nintent: The test intent.\n";
const CMD = 1 << 20, SHIFT = 1 << 17, OPTION = 1 << 19;
const frame = (y: number, x = 0) => ({ x, y, width: 200, height: 20 });

type Item = { title: string; keyEquivalent?: string; modifiers?: number; enabled?: boolean; hidden?: boolean; alternate?: boolean; state?: "on" | "off" | "mixed"; submenu?: Item[] };
const MENU: Item[] = [
  { title: "Kitchen Sink", submenu: [{ title: "Quit Kitchen Sink", keyEquivalent: "q", modifiers: CMD }] },
  { title: "Menu Audit", submenu: [
    { title: "Close Sample", keyEquivalent: "J", modifiers: CMD | SHIFT },
    { title: "Close All Samples", keyEquivalent: "J", modifiers: CMD | SHIFT | OPTION, alternate: true },
    { title: "Mixed selection", state: "mixed" },
    { title: "Disabled sample", enabled: false },
    { title: "Hidden sample", hidden: true },
  ] },
  { title: "Help", submenu: [{ title: "Kitchen Sink Help" }, { title: "Menu Audit Guide" }] },
];

/** The app under the driver: a screen of elements, a menu bar, and what the interaction commands did to it. */
class Model {
  readonly events: string[] = [];
  open: string[] | undefined;
  result = "";
  revealed = false;
  readonly elements = (): Element[] => [
    { key: "status", window: "spark.main", id: "menus-audit-status", role: "staticText", label: "Menu ready", text: "Menu ready", frame: frame(10) },
    { key: "availability", window: "spark.main", id: "menus-audit-availability", frame: frame(40) },
    { key: "a1", parent: "availability", window: "spark.main", text: "hiddenItems: available", frame: frame(40) },
    { key: "a2", parent: "availability", window: "spark.main", text: "alternates: available", frame: frame(60) },
    { key: "view:button", window: "spark.main", id: "go", role: "button", text: "Go", frame: { x: 100, y: this.revealed ? 200 : 900, width: 80, height: 30 } },
    { key: "result", window: "spark.main", id: "go-result", text: this.result, frame: frame(240) },
    { key: "content", window: "spark.main", id: "content", role: "scrollArea", frame: { x: 0, y: 0, width: 800, height: 600 } },
  ];
  private find(path: string[]) {
    let items = MENU, item: Item | undefined;
    for (const title of path) {
      const matches = items.filter(candidate => candidate.title === title && !candidate.alternate);
      item = matches[0] ?? items.find(candidate => candidate.title === title);
      if (!item) throw new DriverError("E_NOT_FOUND", `${title} matches nothing`);
      items = item.submenu ?? [];
    }
    return item!;
  }
  private json(item: Item, path: string[]) {
    return { title: item.title, path, enabled: item.enabled ?? true, hidden: item.hidden ?? false, alternate: item.alternate ?? false, state: item.state ?? "off",
      keyEquivalent: item.keyEquivalent ?? "", modifiers: item.modifiers ?? 0, submenu: !!item.submenu, image: false };
  }
  readonly interact = (message: Record<string, unknown>): Record<string, unknown> => {
    const path = message.path as string[];
    switch (message.command) {
      case "elements": {
        const menus = MENU.map((item, index) => ({ key: `menu:${index}`, window: "menubar", role: "menuBarItem", label: item.title, text: item.title, path: [item.title], frame: frame(0, index * 120) }));
        const open = this.open ? this.find(this.open).submenu!.filter(item => !item.hidden && !item.alternate)
          .map((item, index) => ({ key: `menu:${this.open!.join(".")}.${index}`, window: "menu", role: "menuItem", label: item.title, text: item.title, path: [...this.open!, item.title], frame: frame(24 + index * 22) })) : [];
        return { windows: [{ id: "spark.main", title: "Kitchen Sink", type: "window", key: false, main: true, visible: false, frame: { x: 0, y: 0, width: 800, height: 600 } }], elements: [...this.elements(), ...menus, ...open] };
      }
      case "settle": return { settled: true };
      case "reveal": this.revealed = true; return { scrolled: true };
      case "press": this.result = "ok"; return {};
      case "scroll": case "key":
        if (message.command === "key" && message.key === "\u001b" && this.open) { this.events.push(`Closed ${this.open.join(" > ")}`); this.open = undefined; }
        return {};
      case "menuItem": {
        const item = this.find(path), siblings = this.find(path.slice(0, -1)).submenu ?? MENU, index = siblings.indexOf(item);
        const alternates = [];
        for (let next = index + 1; siblings[next]?.alternate; next++) alternates.push(this.json(siblings[next]!, [...path.slice(0, -1), siblings[next]!.title]));
        return { ...this.json(item, path), alternates };
      }
      case "menuOpen": case "helpSearch":
        this.open = message.command === "helpSearch" ? ["Help"] : path;
        this.events.push(`Opened ${this.open.join(" > ")}`);
        return message.command === "helpSearch" ? { helpMenu: "Help", results: [["Help", "Menu Audit Guide"]].filter(result => result.at(-1)!.includes(String(message.query))) } : { items: [] };
      case "menuClose": if (this.open) this.events.push(`Closed ${this.open.join(" > ")}`); this.open = undefined; return { closed: true };
      case "menuSelect": {
        const item = this.find(path);
        if (item.enabled === false) throw new DriverError("E_DISABLED", `${path.join(" > ")} is disabled`);
        this.open = undefined;
        this.events.push(`Action ${item.title}`);
        return {};
      }
    }
    throw new DriverError("E_UNKNOWN_COMMAND", `Unknown command ${message.command}`);
  };
}

async function run(commands: string, header = "", model = new Model(), interact: Interact | null = model.interact) {
  const dir = mkdtempSync(path.join(tmpdir(), "e2e-native-"));
  mkdirSync(path.join(dir, "flows/area"), { recursive: true });
  writeFileSync(path.join(dir, "flows/area/test.yaml"), `${HEADER}${header}---\n- launchApp\n${commands}`);
  const app = new FakeApp({}, undefined, interact ?? undefined);
  const driver = new DriverBackend(app);
  const results = await runFlows([path.join(dir, "flows/area/test.yaml")], { backends: [driver, new NativeBackend(driver)], runDir: path.join(dir, "run"), clock: new VirtualClock() });
  return { result: results[0]!, app, model, interactions: app.log.filter(line => /^[a-zA-Z]+ \{/.test(line) && !line.startsWith("navigate")) };
}

describe("elements and text", () => {
  test("tapOn scrolls its target into view, waits for mounts to settle, then presses its re-resolved center", async () => {
    const { result, interactions } = await run("- tapOn: { id: go }\n- assertText: { id: go-result, equals: ok }");
    expect(result.status, JSON.stringify(result.failure)).toBe("passed");
    expect(interactions).toEqual([
      'reveal {"window":"spark.main","key":"view:button"}', expect.stringMatching(/^settle \{"timeoutMs":(49\d\d|5000)\}$/),
      'press {"window":"spark.main","x":140,"y":215,"modifiers":0}',
    ]);
  });

  test("a window-relative point is pressed without revealing a view", async () => {
    const { result, interactions } = await run('- tapOn: { point: "10,20", window: main }');
    expect(result.status, JSON.stringify(result.failure)).toBe("passed");
    expect(interactions.filter(line => !line.startsWith("settle"))).toEqual(['press {"window":"spark.main","x":10,"y":20,"modifiers":0}']);
  });

  test("scoped text selectors match inside the element with the id, including that element's own text", async () => {
    const { result } = await run([
      "- assertVisible: { text: Menu ready, within: { id: menus-audit-status } }",
      "- assertVisible: { text: \"hiddenItems: available\", within: { id: menus-audit-availability } }",
      "- assertNotVisible: { text: Menu ready, within: { id: menus-audit-availability } }",
      "- assertText: { id: menus-audit-availability, equals: \"hiddenItems: available\\nalternates: available\" }",
    ].join("\n"));
    expect(result.status, JSON.stringify(result.failure)).toBe("passed");
  });

  test("assertText waits for the text and then fails as an assertion with the actual text", async () => {
    const { result } = await run("- assertText: { id: go-result, equals: ok, timeout: 1s }");
    expect(result.failure).toMatchObject({ kind: "assertion", message: 'go-result is "", expected "ok"' });
    expect(result.failure!.artifacts.map(artifact => path.basename(artifact.path))).toContain("elements-native.json");
  });

  test("fullText joins the outermost text holders under an element in reading order", () => {
    const elements: Element[] = [
      { key: "root", window: "w", id: "root", frame: frame(0) },
      { key: "b", parent: "root", window: "w", text: "second", frame: frame(30) },
      { key: "a", parent: "root", window: "w", text: "first", frame: frame(10) },
      { key: "inner", parent: "a", window: "w", text: "nested", frame: frame(10) },
    ];
    expect(fullText(elements[0]!, elements)).toBe("first\nsecond");
    expect(fullText(elements[3]!, elements)).toBe("nested");
  });

  test("scroll sends a pixel delta at the target's center; down reveals content below", async () => {
    const { result, interactions } = await run("- scroll: { on: { id: content }, direction: down, amount: 2000 }\n- scroll: { on: { id: content }, direction: up, amount: 2000 }");
    expect(result.status, JSON.stringify(result.failure)).toBe("passed");
    expect(interactions).toEqual([
      'scroll {"window":"spark.main","x":400,"y":300,"dx":0,"dy":-2000}',
      'scroll {"window":"spark.main","x":400,"y":300,"dx":0,"dy":2000}',
    ]);
  });
});

describe("menus and keys", () => {
  test("menu item state, shortcut and Option alternate", async () => {
    const { result } = await run([
      '- assertMenuItem: { path: "Menu Audit > Close Sample", enabled: true, shortcut: "cmd+shift+j" }',
      '- assertMenuAlternate: { path: "Menu Audit > Close Sample", modifier: option, becomes: "Close All Samples" }',
    ].join("\n"));
    expect(result.status, JSON.stringify(result.failure)).toBe("passed");

    const wrong = await run('- assertMenuItem: { path: "Menu Audit > Close Sample", shortcut: "cmd+j", timeout: 1s }');
    expect(wrong.result.failure).toMatchObject({ kind: "assertion", message: "Menu Audit > Close Sample has Cmd+Shift+J, expected Cmd+J" });
    const disabled = await run('- assertMenuItem: { path: "Menu Audit > Disabled sample", enabled: true, timeout: 1s }');
    expect(disabled.result.failure).toMatchObject({ kind: "assertion", message: "Menu Audit > Disabled sample is disabled" });
    const missing = await run('- assertMenuItem: { path: "Menu Audit > Nope", timeout: 1s }');
    expect(missing.result.failure?.kind).toBe("not-found");
  });

  test("AppKit's uppercase key equivalent means Shift", () => {
    expect(itemShortcut({ keyEquivalent: "J", modifiers: CMD })).toEqual({ key: "j", modifiers: CMD | SHIFT });
    expect(itemShortcut({ keyEquivalent: "j", modifiers: CMD | (1 << 8) })).toEqual({ key: "j", modifiers: CMD });
  });

  test("opening a menu from the menu bar, Escape, choosing an item and a shortcut", async () => {
    const { result, interactions, model } = await run([
      "- tapOn: { role: menuBarItem, label: Menu Audit }",
      "- assertVisible: Mixed selection",
      "- assertNotVisible: Hidden sample",
      "- assertNotVisible: Close All Samples",
      "- pressKey: Escape",
      "- assertNotVisible: Mixed selection",
      "- selectMenu: Menu Audit > Close Sample",
      "- shortcut: cmd+alt+shift+j",
    ].join("\n"));
    expect(result.status, JSON.stringify(result.failure)).toBe("passed");
    expect(model.events).toEqual(["Opened Menu Audit", "Closed Menu Audit", "Action Close Sample"]);
    expect(interactions).toEqual([
      'menuOpen {"path":["Menu Audit"]}',
      'key {"key":"\\u001b","modifiers":0}',
      'menuItem {"path":["Menu Audit","Close Sample"]}',
      'menuSelect {"path":["Menu Audit","Close Sample"]}',
      `key {"key":"j","modifiers":${CMD | OPTION | SHIFT}}`,
      'menuClose {}',
    ]);
  });

  test("tapOn on an open menu's item chooses it; selectMenu never chooses a disabled item", async () => {
    const { result, model } = await run("- tapOn: { role: menuBarItem, label: Menu Audit }\n- tapOn: Close Sample");
    expect(result.status, JSON.stringify(result.failure)).toBe("passed");
    expect(model.events).toEqual(["Opened Menu Audit", "Action Close Sample"]);
    const disabled = await run('- selectMenu: { path: "Menu Audit > Disabled sample", timeout: 1s }');
    expect(disabled.result.failure).toMatchObject({ kind: "assertion", message: "Menu Audit > Disabled sample is disabled" });
    expect(disabled.interactions.filter(line => line.startsWith("menuSelect"))).toEqual([]);
  });

  test("a menu the flow opened is closed when the flow fails", async () => {
    const { result, model } = await run("- tapOn: { role: menuBarItem, label: Menu Audit }\n- assertVisible: { text: Nope, timeout: 1s }");
    expect(result.failure?.kind).toBe("not-found");
    expect(model.events).toEqual(["Opened Menu Audit", "Closed Menu Audit"]);
  });

  test("Help search opens the Help menu and finds the expected item", async () => {
    const { result, model } = await run('- searchHelpMenu: { query: Menu Audit Guide, expectItem: "Help > Menu Audit Guide" }\n- pressKey: Escape');
    expect(result.status, JSON.stringify(result.failure)).toBe("passed");
    expect(model.events).toEqual(["Opened Help", "Closed Help"]);
    const miss = await run('- searchHelpMenu: { query: Guide, expectItem: "Help > Other", timeout: 1s }');
    expect(miss.result.failure).toMatchObject({ kind: "assertion", message: 'Help search for "Guide" lists "Help > Menu Audit Guide", not "Help > Other"' });
  });

  test("keys and modifiers the driver cannot type are typed failures", async () => {
    const media = await run("- pressKey: mediaplaypause");
    expect(media.result.failure).toMatchObject({ kind: "unsupported" });
  });
});

describe("manual steps", () => {
  const step = "- manualStep:\n    instruction: Look at the screen.\n    expect: It looks right.\n    evidence: screenshot\n    signoff: required";

  test("a partial flow records the step and its screenshot evidence for the sign-off", async () => {
    const { result, app } = await run(step, "manual: partial\n");
    expect(result.status, JSON.stringify(result.failure)).toBe("passed");
    expect(result.manual).toEqual([expect.objectContaining({ instruction: "Look at the screen.", expect: "It looks right.", evidence: "screenshot", signoff: "required" })]);
    expect(path.basename(result.manual[0]!.artifacts[0]!.path)).toBe("manual-1.png");
    expect(result.artifacts).toEqual(result.manual[0]!.artifacts);
    expect(app.log).toContain("capture main capture-1");
  });

  test("a required sign-off needs a manual flow", async () => {
    const { result } = await run(step);
    expect(result.failure).toMatchObject({ kind: "invalid", command: "manualStep" });
  });
});

test("an app whose driver predates the interaction commands fails as unsupported", async () => {
  const { result } = await run("- tapOn: { id: go }", "", new Model(), null);
  expect(result.failure).toMatchObject({ kind: "unsupported", message: expect.stringContaining("rebuild the app") });
});

test("--native attaches to a driver session and excludes --pointer", async () => {
  const errors: string[] = [];
  const io = { backends: { other: () => ({ name: "other" } as never) }, stdout: () => {}, stderr: (line: string) => errors.push(line) };
  expect(await runCommand(["--native"], io)).toBe(2);
  expect(await runCommand(["--native", "--pointer"], io)).toBe(2);
  expect(errors).toEqual(["--native requires the driver backend", expect.stringContaining("--native and --pointer both click")]);
});
