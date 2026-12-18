// Visible macOS dialogs are hosted by AppKit, sometimes in a separate process. Read the
// app's own views through the driver and interact with its focused panel through AX.
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { KitchenSinkApp } from "../kitchen-sink.ts";
import { Failure, type Backend, type CommandHandler, type Element, type Rect, type Session, type WindowInfo } from "./backend.ts";
import { DriverBackend } from "./driver-backend.ts";
import { matchesText, parseSelector } from "./selectors.ts";
import { NativeBackend } from "./native-backend.ts";

type Panel = { kind?: string; title?: string; frame?: Rect; buttons?: string[]; default?: string; elements?: Element[]; error?: string };

export function checkDialog(panel: Panel, args: Record<string, unknown>) {
  if (args.attachedTo || args.kind === "sheet") throw new Failure("unsupported", "Dialog sheets are not supported");
  if (!panel.kind || (args.kind && args.kind !== panel.kind)) throw new Failure("assertion", `Expected ${args.kind ?? "a dialog"}, found ${panel.kind ?? "none"}`);
  if (args.text !== undefined) {
    const match = parseSelector({ text: args.text }, "macos").atom.text!;
    if (!panel.elements?.some(el => matchesText(match, el.text))) throw new Failure("assertion", `Dialog does not show ${args.text}`);
  }
  if (args.default && args.default !== panel.default) throw new Failure("assertion", `Default button is ${panel.default}, expected ${args.default}`);
  if (args.buttons && JSON.stringify([...(args.buttons as string[])].sort()) !== JSON.stringify(panel.buttons?.slice().sort()))
    throw new Failure("assertion", `Expected buttons ${args.buttons}, found ${panel.buttons}`);
}

export class DialogBackend implements Backend {
  readonly name = "dialogs";
  readonly kind = "black-box";
  readonly platform = "macos";
  readonly matrix = new Set<string>();
  private app: KitchenSinkApp;
  private driver: DriverBackend;
  private native: NativeBackend;
  private child?: ChildProcessWithoutNullStreams;
  private lines?: AsyncIterator<string>;
  constructor(artifact: string, private readonly tmp: string) {
    this.app = new KitchenSinkApp(artifact);
    this.driver = new DriverBackend(this.app);
    this.native = new NativeBackend(this.driver);
  }

  async start(session: Session) {
    await this.native.start(session);
    await this.driver.start(session);
  }
  async stop() {
    this.child?.stdin.end();
    try { await this.driver.restorePointer(); } finally { await this.driver.stop(); }
  }

  private async call(action: string, args: Record<string, unknown> = {}): Promise<Panel> {
    if (!this.child || !this.lines) throw new Failure("invalid", "Launch the dialog app first");
    this.child.stdin.write(JSON.stringify({ action, ...args }) + "\n");
    const timer = setTimeout(() => this.child?.kill(), 15000);
    const line = await this.lines.next().finally(() => clearTimeout(timer));
    if (line.done) throw new Failure("error", "The macOS dialog helper exited");
    const reply = JSON.parse(line.value) as Panel;
    if (reply.error) throw new Failure("error", reply.error);
    return reply;
  }

  async elements() {
    const panel = await this.call("snapshot");
    return panel.elements ?? this.native.elements();
  }
  async windows(): Promise<WindowInfo[]> {
    const panel = await this.call("snapshot");
    return panel.kind ? [{ id: "dialog", title: panel.title!, main: false, key: true, frame: panel.frame! }] : this.native.windows();
  }

  readonly commands: Readonly<Record<string, CommandHandler>> = {
    launchApp: async (args, context) => {
      if (this.child) throw new Failure("unsupported", "One dialog launch per flow");
      const { executable } = this.app.isolatedLaunch();
      await this.driver.commands.launchApp!({ ...args, env: { ...args.env as object, SPARK_TEST_PICKER_FOLDER: this.tmp } }, context);
      // Prepare the visible key window without posting either generated mouse event.
      const { pid } = await this.driver.pointerEvents("main", { x: 1, y: 1 });
      this.child = spawn("xcrun", ["swift", path.resolve(import.meta.dirname, "../gui.swift"), executable, "dialogs", this.tmp, String(pid)]);
      this.child.stderr.pipe(process.stderr, { end: false });
      this.lines = createInterface({ input: this.child.stdout })[Symbol.asyncIterator]();
      await this.call("ready");
    },
    tapOn: async (args, context) => {
      if (args.modifiers) throw new Failure("unsupported", "Only plain dialog taps are supported");
      const { element } = await context.target();
      if (element.window === "dialog") await this.call("press", { key: element.key });
      else await this.call("main", { id: element.id });
    },
    assertText: (args, context) => this.native.commands.assertText!(args, context),
    closeWindow: async (args, context) => {
      if (args.via || (await context.window(args.window ?? "key")).id !== "dialog") throw new Failure("unsupported", "Can only close the focused panel");
      await this.call("close");
    },
    assertDialog: (args, context) => context.eventually(async () => checkDialog(await this.call("snapshot"), args)),
    inputText: async args => {
      if (args.into) throw new Failure("unsupported", "Only focused dialog fields support typing");
      await this.call("type", { text: args.text });
    },
    pressKey: async args => { await this.call("key", { key: args.key }); },
    createFixture: async args => {
      if ((args.encoding && args.encoding !== "utf-8") || path.dirname(String(args.path)) !== this.tmp) throw new Failure("invalid", "Expected a UTF-8 fixture in the flow's TMP");
      writeFileSync(String(args.path), String(args.contents ?? ""), { flag: "wx" });
    },
    handleDialog: async args => {
      const files = args.files as string[] | undefined;
      if (args.confirmOverwrite || (files && (files.length !== 1 || path.dirname(files[0]!) !== this.tmp)) || (args.path && args.path !== this.tmp))
        throw new Failure("invalid", "Only private dialog fixtures are supported");
      await this.call("handle", { kind: args.kind, cancel: args.cancel, name: files ? path.basename(files[0]!) : args.name });
    },
  };
}
