# E2E verification flows

Kitchen Sink behavior is verified by YAML flows. The format uses Maestro's core
vocabulary with Maestro semantics, plus desktop extensions. This page covers how to
write a flow and check it. The full command list is in
[e2e-flow-commands.md](e2e-flow-commands.md), which is generated from the catalog.
[Running flows](#running-flows) covers the runner, its reports and its backend
interface.

## Layout

```
e2e/
  schema/                     # generated JSON Schemas (do not edit)
  gate.yaml                   # release-gate manifest
  budgets.yaml                # performance baselines per reference machine
  checks/<area>.yaml          # check registry, one file per area
  flows/<area>/<name>.yaml    # one behavior per flow; these are gate flows
  subflows/                   # reusable command lists (runFlow)
  fixtures/                   # docs, volumes, appcasts, clipboard payloads, network mocks
  golden/<platform>/<appearance>/<locale>/<name>.png   # see Visual goldens
```

The CLI knows a file's kind from where it is: `checks/<area>.yaml` is a registry,
`gate.yaml` is the manifest, `budgets.yaml` is the budgets file, anything under `subflows/` is a subflow, and anything
under `flows/` is a flow. A directory scan skips YAML anywhere else, such as fixtures.
A file you name on the command line outside those folders is checked as a flow.

## Workflow for a flows task

1. Add the checks your flow proves to `e2e/checks/<area>.yaml`, with the SDK surface
   each one `covers` (see [Check registry](#check-registry)).
2. Write `e2e/flows/<area>/<name>.yaml`: a header, `---`, then the commands. List
   the check IDs in `checks:`.
3. Run `bun run e2e:lint e2e/flows/<area>` and fix every finding. Lint also runs
   validation, so a clean lint means the files are valid too.
4. Run it: `bun run e2e:run e2e/flows/<area>/<name>.yaml --agent` (see
   [Running flows](#running-flows)).
5. Before you open a PR, run `bun run e2e:lint` with no arguments. It checks all of `e2e/`.
6. Run `bun run e2e:coverage` and fix every problem in your area (see
   [Coverage](#coverage)). Surface outside your area may stay uncovered.

```sh
bun run e2e:validate [paths…]          # syntax + schema + semantic checks
bun run e2e:lint [paths…]              # validate, plus the authoring rules below
bun run e2e:coverage [paths…] [--json] # checks ↔ flows ↔ SDK surface
```

Each problem prints as `file:line:column: message [rule]`. The exit code is 0 when
clean, 1 when there are problems and 2 for a usage error.

## A flow

```yaml
appId: so.legend.kitchensink
name: Reaction button increments
intent: Clicking the heart reaction bumps the count with a pop animation.
checks: [CTRL-BTN-01, FLR-COUNT-01]
tags: [smoke]
---
- launchApp: { clearState: true }
- tapOn: "Tighten the loop"
- tapOn: { id: reaction-heart }
- assertVisible: "❤️ 13"
- takeScreenshot: reacted
```

Header keys: `appId` and `name` are required. The others are `intent`, `checks`,
`tags`, `platforms` (`macos`, `windows`), `build` (`release` or `dev`), `manual`
(`false`, `partial`, `true`), `timeout`, `matrix` (`appearance`, `locale`,
`reduceMotion`; the flow runs once per combination), `env`, `onFlowStart` and
`onFlowComplete` (command lists). Write `intent` in plain English: agents use it to
repair a flow when it breaks. Unknown keys are errors.

A subflow is just a command list, with no header and no `---`.

## Commands

Each list item holds exactly one command. A command has up to three forms:

| Form | Example | Means |
|---|---|---|
| bare | `- launchApp` | no arguments (only for commands with nothing required) |
| value | `- pressKey: Escape` | the command's main key: `{ key: Escape }` |
| mapping | `- pressKey: { key: Escape, timeout: 2s }` | full form |

For selector commands such as `tapOn`, `assertVisible` and `hoverOn`, a bare string is
visible text and the mapping is a selector: `tapOn: { id: reaction-heart }`.

Every mapping form also takes:

- `when`: run the command only if the condition holds. It accepts `{ platform, visible,
  notVisible, matrix }`, for example
  `assertMotion: { target: { id: sheet }, kind: spring, when: { matrix: { reduceMotion: false } } }`.
  Every key in `when.matrix` must be a dimension and value from the header's `matrix`.
  `assertPaused` uses its own `when` argument (the paused state). To make it
  conditional, wrap it: `runFlow: { when: {…}, commands: [ … ] }`.
- `timeout`: overrides the implicit wait for the target (default 5s). A pointer `tapOn` also waits
  within it for the screen to stop mounting, and taps anyway once it is spent.

Some commands contain other commands: `repeat.commands`, `runFlow.commands`,
`measure.run`, `assertNoLeaks.run`, `interruptAt.with`, and `during` in
`assertFrames`, `assertNoFlicker` and `assertNoLayoutThrash`. These are validated
like top-level commands.

Durations look like `120ms`, `1.5s` or `2m`. A bare integer is milliseconds, as in
Maestro (`extendedWaitUntil: { visible: Done, timeout: 10000 }`).

`runFlow` paths are relative to `e2e/`, as in `runFlow: subflows/reset-state.yaml`.
Paths that start with `./` or `../` are relative to the current file.

### Selectors

```yaml
- tapOn: "Save"                                  # visible text
- tapOn: "/❤️ \\d+/"                              # /regex/ (must compile)
- tapOn: { id: reaction-heart }                  # testID: AX identifier / UIA AutomationId
- tapOn: { role: button, label: "Close" }
- tapOn: { text: "Row 3", within: { id: sidebar } }
- tapOn: { role: tab, index: 2, window: { title: "notes.md" } }
- tapOn: { below: "Username", role: textField }  # also above / leftOf / rightOf
- tapOn: { text: { macos: "Settings…", windows: "Options" } }
```

A window selector is `key`, `main`, or a mapping with `title`, `index`, `type` or `id`.
Prefer `id`. A `point` selector only passes lint when it sits inside an element with
an id (`{ point: "50%,50%", within: { id: canvas } }`). If the element you need has no
id, give it a testID in the app. Don't click by coordinates.

### `${VAR}` interpolation

Values may reference `${VAR}`: header `env`, `runFlow` env, and runner variables such
as `${FIXTURES}`, `${TMP}` and `${APP_PATH}`. The parser keeps them literal and the
runner substitutes them. Flows are plain YAML, so **quote a `${VAR}` value inside
`{ }` or `[ ]`**. Unquoted, the `{` is YAML syntax:

```yaml
- launchApp: { openFile: "${FIXTURES}/docs/notes.md" }   # flow mapping: quoted
- launchApp:
    openFile: ${FIXTURES}/docs/notes.md                  # block mapping: quotes optional
```

If you forget the quotes, the error points at the `{` and suggests the fix.

### Black-box and driver commands

The macOS gate uses the in-process native backend for interaction commands.
Only the opt-in pointer backend sends system input. Commands marked **driver** in the
reference use the Spark in-app driver ([#52](https://github.com/LegendApp/legend-spark/issues/52)),
so reviewers can spot white-box steps. These include motion and virtual-clock
commands, frame timing, performance, `assertState`, and:

- `setAppAppearance`: overrides the app's own appearance in-process. `setAppearance`
  changes the OS setting instead.
- `takeScreenshot` and `assertScreenshot`: captured in-process by the driver, so they
  need no screen-recording permission. See [Visual goldens](#visual-goldens).

A driver-only run checks `id` visibility in the rendered hierarchy. Adding
`--native` provides scoped selectors, including text and roles. A `within` match
can be the scope view itself or a descendant. Mounted views can be offscreen.

There is no `retry` and no sleep command. Every command waits for its target, and a
flaky flow counts as a failed flow. Use `extendedWaitUntil` to wait for state, or
`setClock: virtual` with `advanceClock` to step through animation.

## Running flows

```sh
bun run e2e:run [flow|dir…] [--backend name[,name…]] [--native|--pointer] [--agent] [--report dir] [--app path]
```

With no paths it runs every flow under `e2e/flows`. A directory runs the flows under
it. `--backend` picks backends by name; the default is every available backend.
`--app` is the app under test, also available to flows as `${APP_PATH}`. The exit code
is 0 when every flow passed or was skipped, 1 when one failed, and 2 for a usage error.

On macOS, use `--native` with the default driver to match the gate. It handles
clicks, scrolling, keystrokes, shortcuts, text assertions, menu actions and Help
item lookup through the app's own AppKit views and menus. It scrolls a target
into view and resolves its position again before clicking. A hidden window can
briefly be ordered behind other windows at zero opacity. The app stays inactive
and the runner sends no global input. Menu checks exercise validation, alternate
items and callbacks. Inspect menu appearance separately because these menus
are never drawn. A system Help search still needs a manual check.

`--pointer` and `--native` are mutually exclusive. Both require the driver.
See [The driver backend](#the-driver-backend) and [the driver protocol](test-driver.md).

```sh
cd examples/kitchen-sink && bun run rebuild:macos            # once, and after native changes
bun run e2e:run e2e/flows/infra/catalog-driver.yaml --backend driver
```

### Semantics

- **Implicit waits.** A command waits for its target, polling every 100ms. The default
  is 5s; a command's `timeout` overrides it. `assertVisible` and
  `extendedWaitUntil: { visible }` wait for at least one match. `assertNotVisible` and
  `extendedWaitUntil: { notVisible }` wait for none. Commands that act on a target, such as
  `tapOn`, wait for exactly one.
- **Zero retries.** Only lookups and checks are polled. An action runs once. The first
  failure ends the flow, and a failed flow is never rerun.
- **Flow timeout.** The header `timeout` bounds the whole flow. The default is 10 minutes.
- **`when`** checks `platform` and `matrix` first, then `visible` and `notVisible` once,
  without waiting. A command whose condition is false is reported as a `skipped` step.
- **Matrix.** The flow runs once per combination of the header `matrix`, in header order.
  Each combination gets its own result, such as `flows/windows/sheet[appearance=dark]`.
  A dimension that no active backend applies is an `unsupported` failure.
- **`platforms`.** A flow that excludes the running platform is reported as `skipped`
  with the reason.
- **Variables.** `${FIXTURES}` is `<e2e root>/fixtures`. `${TMP}` is a fresh directory per
  flow run. `${APP_PATH}` is set by `--app`. Header `env` can use these, and `runFlow`
  env overrides both for its commands. An undefined variable fails the command.
- **`runFlow`.** A file must be a valid subflow, and a cycle is an error. Failures inside
  it report the failing command plus every call site (`stack`).
- **`repeat`** checks `while` before each iteration and stops after `times`. With only
  `while`, the flow timeout bounds it.
- **Restoration.** Commands that change OS or app state register an undo. When the flow
  exits (pass, failure, timeout or Ctrl-C), the runner runs `onFlowComplete`, then the
  undos last-in first-out, then stops the backends. If a restoration fails, a flow that
  otherwise passed fails with kind `restore`.

### Selector semantics

Backends find elements. The runner applies the rest, so every backend behaves the same:

- `text` and `label` match the whole value after trimming. A `/regex/` is a search.
  `id` and `role` are exact. Per-platform text uses the running platform's variant. If
  that variant is missing, the command fails.
- `within`, `window` and relation anchors must each match exactly one element or window.
  An inner part inherits the outer `window`.
- Matches are in reading order (top to bottom, then left to right), and `index` picks one.
  With `below`, `above`, `leftOf` or `rightOf`, matches are ordered nearest first and the
  nearest wins. A relation holds when the element's center is past the anchor's edge.
- `point` is a percentage of, or an offset from the top-left of, its `within` element or
  its window.
- A miss is `not-found` and lists up to five nearby candidates: the elements whose id,
  label or text are closest. More than one match is `ambiguous` and lists every match.

### Reports

Each run writes to `artifacts/e2e/run-<timestamp>-<suffix>` by default. Use
`--report` to choose another directory.

```
report.json                    # the gate and dashboards read this
junit.xml                      # one testsuite per flow file
index.html                     # static page; open it in a browser
<flow path>/<matrix or "run">/
  tmp/                         # ${TMP}
  output/                      # takeScreenshot and other files the flow asked for
  screenshots/                 # assertScreenshot: <name>.png, and on failure <name>.expected.png, <name>.diff.png
  failure/                     # bundle.json, elements-<backend>.json, screenshots, driver trace
  backend-<name>/              # the backend's private directory (Session.dir)
```

When a command fails, the runner collects failure evidence before `onFlowComplete`
and restoration change the app. Each failed flow writes `failure/bundle.json` with
the failure, follow-up errors, and relative links to available evidence such as
screenshots, trees and logs.
The normal run reports list the bundle alongside those artifacts.

`report.json` has `version`, `startedAt`, `durationMs`, `platform`, `backends`,
`interrupted`, `summary` (`total`, `passed`, `failed`, `skipped`) and `flows`. Each flow
has `id`, `file`, `name`, `intent`, `checks`, `tags`, `matrix`, `status`, `skipReason`,
`durationMs`, `steps` (every command run, with `depth`, `status` and duration), `failure`,
`errors` (problems after the first failure), `artifacts`, `goldens` (see [Visual goldens](#visual-goldens)) and `metrics` (see [Metrics](#metrics)). A `failure` has `kind`,
`message`, `command`, `location`, `stack`, `candidates`, `matches`, `artifacts` and, for
invalid flows, `diagnostics`. Artifact and golden paths are relative to the run directory.
Artifact kinds are `screenshot`, `golden` (the expected image of a failed
`assertScreenshot`), `diff`, `elements`, `logs`, `trace`, `recording` and `output`. The
HTML page shows `screenshot`, `golden` and `diff` inline.

Failure kinds: `assertion`, `not-found`, `ambiguous`, `unsupported` (a command, selector
or matrix dimension the active backends cannot handle; never skipped silently),
`invalid` (an undefined variable, an unreadable `runFlow` file, a cycle), `format`,
`timeout`, `interrupted`, `restore` and `error` (an unexpected backend error).

### Agent mode

`--agent` prints one JSON object per line:

| `event` | Fields |
| --- | --- |
| `run-start` | `runDir`, `platform`, `backends`, `files` |
| `flow-start` | `id`, `file`, `name`, `intent`, `matrix` |
| `flow-end` | Everything in the report's flow entry except `steps`. `failure.location` and `failure.stack` are `file:line:column` strings, and artifact paths are absolute. |
| `run-end` | `summary`, `interrupted`, `reports` (`json`, `junit`, `html`) |

To repair a failing flow, read `intent`, go to `failure.location`, and compare the
selector with `failure.candidates`. Then open the screenshot and the
`elements-<backend>.json` dump from `failure.artifacts`.

### Backends

A backend implements `Backend` in `scripts/e2e/runner/backend.ts` and is registered by
name in `BACKENDS` in `scripts/e2e/runner/run.ts`.

- `kind` is `black-box` (interaction commands) or `driver` (in-process).
  Commands marked **driver** run only on a driver backend. Other commands run only on a
  black-box backend, except lifecycle commands, which either kind may own. Visibility
  checks (`assertVisible`, `assertNotVisible`, `extendedWaitUntil`, `when`) use the
  black-box backend. When only a driver backend is active, they use the driver's
  `queryKeys` (in-process, white-box), and any other selector key is `unsupported`.
- `commands` is the dispatch table. If no eligible backend has a command, the flow fails
  with `unsupported`, naming the backend. The runner itself runs `runFlow`, `repeat`,
  `extendedWaitUntil`, `assertVisible` and `assertNotVisible`.
- Selectors: implement `elements()` (every visible element, in screen coordinates, with
  `parent` keys) and the runner matches everything, lists candidates and dumps the tree.
  A backend that cannot list elements implements `query()` with the atom keys it
  supports in `queryKeys`. Any other selector key is `unsupported`. `windows()` lists
  windows front to back.
- Handlers get a `CommandContext`. It has `target()`, `resolve(selector)` and
  `window(selector)` (waits with the shared semantics), `eventually(check)` (polls a
  check that throws `Failure("assertion", …)`), `onRestore(label, undo)`, `run(commands)`
  for nested commands, `outputDir` with `addArtifact` for files the flow asked for, and
  `metric(name, value)` for measurements the gate checks against budgets.
- `screenshot(file, window)` writes a PNG of a window (the main window when `window` is
  undefined) and returns `{ frame, scale }`: the captured area in the coordinate space of
  element frames, and its pixels per point. The runner implements `takeScreenshot` and
  `assertScreenshot` with it, so they behave the same on every backend; it uses the first
  backend of the kind the catalog asks for (driver) that has `screenshot`.
- `matrix` lists the dimensions the backend applies, from `session.matrix` in `start`.
  `collect(dir)` writes failure evidence: a screenshot, logs, a driver trace.

### The driver backend

`--backend driver` (`scripts/e2e/runner/driver-backend.ts`) runs flows in-process through
the Spark in-app driver ([docs/test-driver.md](test-driver.md)). The app never shows a
window, activates or takes focus, and needs no TCC permission. It drives the Kitchen Sink:
the `--app` bundle (the gate passes its release build), or the last development build.
A development build loads JavaScript over HTTP, so the backend bundles the current
source once per run (`expo export:embed`, no Metro) and serves it to each launch; a release
build runs its embedded bundle. A flow whose `appId` is not the app's bundle identifier
fails with `invalid`.

Add `--pointer` to `e2e:run --backend driver` to attach the macOS OS pointer backend for
`tapOn`. This opts into showing and activating target windows and requires Accessibility access.
It uses driver testIDs for lookup and real Quartz mouse events for input; it does not provide
an AX tree or other gestures. With `--pointer`, visibility checks use the pointer backend's
driver queries, with the same white-box testID semantics. The release gate does not accept
`--pointer`, so flows that need it live in `e2e/pointer/flows/`, outside the gate's `include`.
Keep checks used only by these flows in `e2e/pointer/checks/`. The full coverage check reads both
registries. The main gate checks `e2e/checks/` against its own flows.
`bun run gate:pointer` runs them with `--backend driver --pointer` before a release. See [real pointer input](test-driver.md#real-pointer-input-macos).

| Flow | Driver |
|---|---|
| `launchApp` | Quits a running app, deletes its state for `clearState: true` ([clearState](#clearstate)), then launches in driver mode with the flow's `arguments` (after the driver's own) and `env`. Then it delivers `openUrl` with `navigate` and `openFile` with `openFile`, both through `application:openURLs:` once the first render settles. With `stopApp: false` and the app running, it only delivers `openUrl` and `openFile`; `clearState`, `arguments` and `env` there are `invalid`. `openFile` must be an absolute path to an existing file (`invalid` otherwise). The driver reserves `SPARK_TEST_DRIVER_DIR` and `SPARK_BUNDLE_URL` in `env`, `-RCT_jsLocation` in `arguments`, and `-AppleLanguages`/`-AppleLocale` when the matrix sets `locale`; a flow that sets one is `invalid`. `appId` and `from` are `unsupported`. |
| `stopApp`, end of flow | `quit`: the app's normal termination path |
| `id` selectors (visibility checks, mask selectors) | `waitFor` with no wait, polled by the runner; at most the first visible match in any window. Other selector keys and `within` are `unsupported`. |
| matrix `appearance` | `setAppAppearance` after each launch (the app override; the OS setting is untouched) |
| matrix `locale` | Launch arguments `-AppleLanguages (<locale>) -AppleLocale <locale>` |
| `setAppAppearance` | `setAppAppearance`; lasts until the app quits |
| `takeScreenshot`, `assertScreenshot`, failure screenshot | `capture` of the main window. Element frames are points from the window's top-left, the capture's origin, so masks line up. The `window` key is `unsupported` (the driver cannot list windows). |
| failure evidence | Each launch's app log, and a capture of the main window while the app runs |

#### Session state

A macOS driver flow runs an ad hoc signed clone with fresh bundle and Spark project
identifiers. Each matrix combination gets a separate clone. Relaunches within a flow
reuse its clone, and the runner removes the clone and its supported state after the
flow. Sandboxed apps and apps with identity-bound entitlements cannot be cloned.

The release gate drives the exact artifact and its own state. The bundle ID must
be free of running apps and other exact-artifact driver sessions.

#### clearState

`launchApp: { clearState: true }` (`scripts/e2e/app-state.ts`) deletes what a macOS Spark app
persists, after the app has quit and before it launches. Every location below was found in
the Spark, React Native and React Native WebView code; `<bundle id>` is the app's
`CFBundleIdentifier` and `<namespace>` is `SparkNamespace()`, `spark.desktop.` plus the SHA-256
of `SparkProjectIdentifier` (the bundle identifier when that is absent). `$TMPDIR` is the app's
`NSTemporaryDirectory()` (`getconf DARWIN_USER_TEMP_DIR`).

| Deleted | What lives there |
|---|---|
| `defaults delete <bundle id>` | Everything in `NSUserDefaults`: main and child window frames (`NSWindow Frame <namespace>.main`, `<namespace>.bounds.<id>`), the Spark recent-documents list, window-manager options, Sparkle's skipped versions and settings, React Native dev settings |
| `~/Library/Application Support/<bundle id>` | Spark `settings`, file-system `data`, SQLite, MMKV (under `Spark/`); React Native AsyncStorage and Nitro SQLite |
| `~/Library/Caches/<namespace>`, `~/Library/Caches/<bundle id>` | file-system `cache`; `NSURLCache`, Sparkle downloads, WebKit caches |
| `~/Library/HTTPStorages/<bundle id>`, `<bundle id>.binarycookies` there and in `~/Library/Cookies` | `NSURLSession` cookies and HSTS |
| `~/Library/WebKit/<bundle id>` | WebView website data (`WKWebsiteDataStore.defaultDataStore`) |
| `~/Library/Saved Application State/<bundle id>.savedState` | AppKit window restoration |
| `$TMPDIR/<bundle id>/Spark`, `$TMPDIR/<instance>.setup`, `.lock`, `.sock` | file-system `temp`; the single-instance lock and socket (`<instance>` hashes the bundle ID) |
| `$TMPDIR/legend-codex-workspace/codex-home-<bundle id>` | the codex package's `CODEX_HOME` (a linked `auth.json` is unlinked, never followed) |

Each run writes what existed to `clear-state-<launch>.log` in the flow's backend directory.

Not deleted:

- **Keychain** (`@legendapp/spark/secure-storage`, service `<namespace>`). Only the app is in
  the items' access list, so deleting them with `security` from the runner can raise a Keychain
  prompt, and driver runs never show UI. A flow that needs empty secure storage removes its keys in the app.
- **AppKit's recent documents** (`com.apple.sharedfilelist`): macOS denies access to it.
- **Delivered notifications**: the notification center owns them.

It refuses invalid or `com.apple.*` bundle identifiers, empty project identifiers,
sandboxed apps, and apps that are running (`lsappinfo`). An exact-artifact session
also requires the gate manifest's `appId`. `defaults delete` goes
through `cfprefsd`, so a quit app cannot write a cached domain back. Nothing is globbed.
`e2e/flows/infra/launch-state.yaml` checks it end to end: a setting (Application Support) and
a recent document (the defaults domain) saved by one launch are found by the next and gone after
`clearState`. Window frames never persist in driver mode ([docs/test-driver.md](test-driver.md#focus-and-window-state)),
with or without `clearState`.

Commands without a handler fail as `unsupported`. These include OS settings,
motion and virtual clock, performance commands and `assertState`.
`tests/e2e-driver-backend.test.ts` covers the mapping with a fake driver
(`tests/e2e-driver-fake.ts`) and `tests/e2e-app-state.test.ts` covers clearState;
`e2e/flows/infra/catalog-driver.yaml` and `e2e/flows/infra/launch-state.yaml` run it end to end.

## Visual goldens

`assertScreenshot` compares a capture with a reviewed PNG in the golden store:

```
e2e/golden/<platform>/<appearance>/<locale>/<name>[+<dimension>-<value>…].png
```

- The path comes from the running platform and the flow run's matrix. `appearance` and
  `locale` are directories, so a flow that uses `assertScreenshot` must have both in its
  header `matrix` (validation reports it; a subflow's screenshot in a flow without them
  fails with `invalid`). Every other dimension is appended to the file name, sorted by
  name: `sheet` with `reduceMotion: true` is `sheet+reduceMotion-true.png`. Header order
  never changes a path.
- `name` (and `takeScreenshot`'s `name`) is 1-100 letters, digits, `_` and `-`.

```yaml
matrix: { appearance: [light, dark], locale: [en, ar] }
---
- launchApp
- assertScreenshot: catalog
- assertScreenshot:
    golden: editor
    threshold: 0.05%                  # share of compared pixels that may differ (default 0%)
    tolerance: 3                      # CIEDE2000 per pixel (default 2)
    mask: [{ id: clock }]             # elements to ignore; each must match exactly one
    maskRects: [{ x: 0, y: 0, w: 120, h: 28 }]   # points from the image's top-left
```

### Comparison

`scripts/e2e/golden/diff.ts`, on 8-bit RGBA:

1. Sizes must match. The macOS driver renders at 2× on every display.
2. Masked pixels are skipped: each `mask` element's frame, mapped through the capture's
   `frame` and `scale`, and each `maskRects` rectangle, both grown to whole pixels.
3. A pixel whose bytes differ is converted to CIELAB (values are read as sRGB; golden and
   capture come from the same capture path) and compared with CIEDE2000. Pixels with
   alpha are composited over white and over black, and the larger difference counts, so
   alpha changes are not hidden. A difference up to `tolerance` is the same pixel. ΔE00
   of 1 is about the smallest difference a person can see side by side; the default 2
   absorbs rounding and color-management noise, not visible changes.
4. A pixel beyond the tolerance is tolerated as anti-aliasing when, in either image, it
   has at most two identical neighbours, lies between its darkest and brightest
   neighbour, and one of those sits in a flat region of both images (after Vysniauskas,
   2009). Text and edge blends that shift by a subpixel pass; a moved or recolored shape
   does not.
5. The assertion fails when the differing pixels exceed `threshold` of the compared
   pixels. The default is 0%: with the tolerance and anti-aliasing rules, an unchanged
   screen compares clean, and a one-glyph change still fails.

A failure lists the capture (`screenshot`), the golden (`golden`, copied into the run) and
the diff image (`diff`) in `failure.artifacts`, and the HTML report shows all three. The
diff shows the golden faded to light gray, differing pixels in red, tolerated
anti-aliasing in yellow and masks in blue. A missing golden fails the same way, with only
the capture. The comparison runs once, after the capture; there is no retry.

Each flow result has `goldens`: one entry per `assertScreenshot` that captured, with
`id` (`<platform>/<appearance>/<locale>/<name>`), `golden`, `actual`, `status`
(`passed`, `failed` or `missing`), `diff` and `stats` (`compared`, `different`,
`antialiased`, `ratio`).

### Approving goldens

A run never writes the golden store, and neither does the gate: a missing golden fails,
it is never accepted. Goldens change only through `e2e:golden approve`, in a reviewed commit:

```sh
bun run e2e:golden approve artifacts/e2e/run-…                       # every changed capture in the run
bun run e2e:golden approve artifacts/e2e/run-…/flows/area/name        # one flow, every matrix run
bun run e2e:golden approve artifacts/e2e/run-…/flows/area/name/appearance-dark+locale-ar
bun run e2e:golden approve artifacts/e2e/run-…/flows/area/name/appearance-dark+locale-ar/screenshots/catalog.png   # one image
bun run e2e:golden approve capture.png --to macos/light/en/infra-shell-catalog   # a capture made outside the runner
```

The path selects the `assertScreenshot` captures at or under it, using the run's
`report.json`. Captures that failed or had no golden are copied to their golden path
byte for byte; captures that passed are left alone. For each image it prints `added`
(with the size), `updated` (the pixels that changed, and how many of those are beyond
the default tolerance, or the old and new size) or `unchanged`. Open the capture and the
diff before you approve, and read the approved PNG afterwards. Two captures in the
selection for the same golden are an error; approve one by its path.

`--to` takes a golden ID and is for captures from `bun run ks:capture` (see
[docs/test-driver.md](test-driver.md)), outside a flow run:

```sh
bun run ks:capture --wait-for infra-shell-root --name catalog --appearance dark --locale en --out /tmp/goldens
bun run e2e:golden approve /tmp/goldens/catalog.png --to macos/dark/en/infra-shell-catalog
```

Catalog goldens

| Golden | Screen | Source |
|---|---|---|
| `macos/light/en/infra-shell-catalog` | Launch catalog (`infra-shell-root`) | `e2e/flows/infra/catalog-driver.yaml` against the release build |
| `macos/dark/en/infra-shell-catalog` | The same, dark | The same |

The sidebar subtitle names the build (`release` or `dev`) and the project ID, so a flow that compares them must mask
that line (`mask: [{ id: infra-shell-subtitle }]`), as
`e2e/flows/infra/catalog-driver.yaml` does.

The Arabic catalog has no golden yet: scroll content renders mirrored
([#234](https://github.com/LegendApp/legend-spark/issues/234)), and a golden of a bug
would make the fix fail. Approve `macos/light/ar` and `macos/dark/ar` after #234 lands.

### Determinism

A golden only works if the same build renders the same pixels every time. The driver
(or any backend that implements `screenshot`) must honor these before it captures:

| Source of noise | What the backend must do | #52 driver today |
|---|---|---|
| Layout and React updates in flight | Capture only once mounted UI updates have settled | Yes: `capture` waits for no Fabric mount for 100 ms, else `E_NOT_SETTLED` |
| Animations (Animated, Reanimated, Core Animation) | Capture at rest: settle, or `setClock: virtual` and `advanceClock` to a fixed point; with `reduceMotion` in the matrix, apply it | Settle only; the virtual clock (`setClock`, `advanceClock`) is not implemented |
| Text caret blink | Hide the insertion point, or pin it on, so focused text fields look the same at any moment | Not handled: mask focused fields until it is |
| Clocks and dates on screen | Mask them (`mask: [{ id: … }]`), or pin the app's time and time zone | Not handled: mask |
| Window activation state | Always capture in the same state | Yes: driven apps never activate, so title bars are always inactive |
| Appearance and locale | Apply the matrix values before the first capture | `setAppAppearance` once the first render settles; locale is a launch argument (`-AppleLanguages`) |
| Backing scale | Capture at a fixed scale; goldens are @2x | Renders the view tree at 2x on every display |
| Color space | Compare both images in the same space | The macOS driver renders in sRGB |
| Fonts and OS rendering | Record goldens on the gate target's OS; a macOS major update can change text rendering | Not handled; the store has no OS version segment |
| Content composited by the window server | Check the inactive window appearance | Inactive table selections use the system selection color. Behind-window vibrancy renders as flat gray. Shadows and rounded window corners are omitted. |

## Lint rules

| Rule | Finding |
|---|---|
| `unknown-command` | Not in the catalog. The message suggests the closest command. |
| `no-sleep` | `sleep`, `wait`, `delay`, `pause`, `waitFor…`. |
| `missing-checks` | The flow has no `checks:`, or an empty list. |
| `check-id` | A check ID that is not `PREFIX-NAME-NN`, such as `MW-TEAR-01`. |
| `dev-build` | `build: dev` in a gate flow (under `flows/`). |
| `point-selector` | A `point` selector that is not anchored `within: { id }`. |
| `missing-fixture` | A flow's `${FIXTURES}/…` path that does not exist (also reported by `e2e:validate`). |
| `schema`, `yaml`, `structure` | Validation problems (also reported by `e2e:validate`). |

## Check registry

`e2e/checks/<area>.yaml`. There is one file per area, so parallel agents never edit
the same file:

```yaml
area: windows          # must match the file name
prefix: WIN
checks:
  WIN-FRAME-01:        # <prefix>-<NAME>-<NN>
    title: Frame autosave restores per window ID
    platforms: [macos, windows]
    blocking: true
    spec: "Spec §2 Windows"
    covers:
      - ./windows#openWindow
      - ./windows#setWindowBounds
```

The validator rejects a prefix or file name mismatch, a malformed ID, a missing
`title`, duplicate IDs in a file, and a malformed or repeated `covers` entry.

### Declaring coverage

`covers` lists the `@legendapp/spark` surface the check verifies, as surface IDs:

| Surface | ID | Example |
|---|---|---|
| subpath | `<subpath>` | `./config` |
| export | `<subpath>#<export>` | `./windows#openWindow` |
| availability flag | `<subpath>#<getXAvailability>(<arg>).<flag>` | `./windows#getWindowAvailability().available`, `./ui#getControlAvailability(select).available` |

The subpath is the key in `packages/desktop/package.json` `exports`. A cover also
covers what contains it: a flag covers its function's export, and an export covers
its subpath. Covering `./windows#getWindowAvailability` does not cover its flags,
though. Each flag needs a check that verifies it.

Only list surface the flow really exercises. A cover is a claim that the flow
proves the behavior, and the gate trusts it.

## Coverage

`bun run e2e:coverage` reads every registry and gate flow under `e2e/` and the SDK
surface, then reports:

| Rule | Problem |
|---|---|
| `no-flow` | A registered check that no flow lists in `checks:`. |
| `unregistered-check` | A flow lists a check ID that no registry defines. |
| `duplicate-check` | Two registries define the same check ID. |
| `unknown-cover` | A `covers` entry that is not in the SDK surface (a typo, or a removed export). |
| `schema`, `yaml`, … | A registry or flow that does not validate. The file is left out of coverage. |

Then it lists the uncovered SDK surface, grouped by subpath. The required surface is:

- every subpath in the SDK `exports`, except `./package.json` (package metadata),
- every runtime export of each TypeScript entry, as the type checker sees it
  (type-only exports may be covered, but aren't required),
- every flag of every `get*Availability()` export: one per boolean property of its
  result, and one per value when its first parameter is a string-literal union.

`scripts/api-surface.ts` derives this surface. `tests/api-public-surface.test.ts`
uses the same code for the `docs/api-public-surface.json` snapshot.

Only checks that some flow lists count toward coverage. The exit code is 0 only when
there are no problems and every required item is covered, 1 otherwise, and 2 for a
usage error. Coverage is not part of `bun run test`: most areas have no checks yet,
so it fails today. The [release gate](#release-gate) makes it blocking.

`--json` prints the report for the gate and dashboards:

```jsonc
{
  "ok": false,
  "summary": { "checks": 12, "flows": 9, "required": 313, "covered": 40, "problems": 1 },
  "checks": [{ "id": "WIN-FRAME-01", "area": "windows", "title": "…", "location": { "file": "e2e/checks/windows.yaml", "line": 4, "column": 3 },
               "covers": ["./windows#openWindow"], "flows": ["e2e/flows/windows/frame.yaml"] }],
  "surface": [{ "id": "./windows#openWindow", "kind": "export", "subpath": "./windows", "coveredBy": ["WIN-FRAME-01"] }],
  "problems": [{ "file": "e2e/checks/windows.yaml", "line": 9, "column": 3, "rule": "no-flow", "message": "…", "area": "windows" }]
}
```

`kind` is `subpath`, `export` or `availability`.

## Release gate

```sh
bun run gate --build              # build the local macOS Release app and run the gate
bun run gate                      # reuse the existing artifact for this target
bun run gate --dry-run            # plan only: the target, checks, flows and budgets
bun run gate --target macos-14/arm64@macbook-air-m1-8gb --dry-run   # plan another target
```

The gate certifies one target per run: the machine it runs on. The verdict is PASS
only when every check below passes. The exit code is 0 on PASS, 1 on FAIL (or an
invalid `e2e/gate.yaml`, whose problems it prints), and 2 for a usage error, such as a
`--target` that is not in the manifest. It never passes vacuously. A missing target,
backend, build, flow, baseline, measurement or sign-off is a failure with its own reason.

On macOS, `--build` runs the Kitchen Sink build with embedded JavaScript and local
ad hoc signing. Planning with `--dry-run` skips the build. A failed build or invalid
signature prevents execution. The gate drives the exact artifact and can clear its
saved state. For development, use isolated clones instead.

```sh
APP=examples/kitchen-sink/.spark/platforms/macos/products/macos-arm64/release/KitchenSink.app
bun run e2e:run --native e2e/flows/sdk e2e/flows/app-lifecycle/process.yaml --app "$APP"
```

The gate attaches the macOS native interaction backend to the driver for in-process
clicks, keyboard input, scrolling and menu checks. The process flow always uses a
fresh clone for normal launches. Driver mode bypasses
single-instance forwarding and frame restoration. The clone exercises both across
real process exits. The macOS process check observes the waiting child before a
veto, its removal after the veto, and a single new owner after each approved
relaunch. It verifies that a default relaunch drops the safe-mode flag and
restores the saved frame. Windows keeps the two manual relaunch flows.

The release scripts do not run the gate yet ([#55](https://github.com/LegendApp/legend-spark/issues/55)).
SDK coverage, platform sign-offs and reference-machine measurements remain prerequisites.

### Manifest

`e2e/gate.yaml` (schema: `e2e/schema/gate.schema.json`). Every key is required except
`build.<platform>.verifySignature` and `targets[].machine`.

| Key | Meaning |
|---|---|
| `suite`, `appId` | Names for the report. |
| `build.macos` / `build.windows` | `artifact`: the release build to test, relative to the repository root. `${ARCH}` becomes `arm64` or `x64`. `verifySignature: true` runs `codesign --verify --deep --strict` (macOS; Windows verification is not implemented, so asking for it fails). The flows get the artifact as `${APP_PATH}`. |
| `targets` | `{ os, arch, machine? }`. `os` is `macos-<major>` or `windows-<10\|11>`; `arch` is `arm64` or `x64`, as Spark names them. `machine` names a reference machine from the budgets file: that target runs on that hardware and checks its budgets. |
| `include` | Globs of gate flows, relative to `e2e/`. |
| `blocking` | `{ tags, default }`. A flow blocks the release when it fails if it has one of `tags`, lists a check registered `blocking: true`, or `default` is true. A non-blocking failure is a warning. |
| `retries` | Must be `0`. Flaky means failed; the gate never reruns a flow. |
| `timeBudget` | The longest the whole run may take, such as `45m`. When it passes, the running flow and every later flow fail with `timeout`, and the gate fails. |
| `budgets` | The budgets file, relative to `e2e/`. |
| `coverage` | `{ checks, exports, availability }`. `checks` is the registry directory. `exports` requires every subpath and runtime export, and `availability` requires every availability flag. |
| `signoffs` | The manual sign-off file, relative to the repository root. |
| `report` | `{ json, html }`, relative to the repository root. The runner's own report goes in `run/` next to `json`. |

**Target detection.** The gate reads the macOS major version (`sw_vers`) or the Windows
build (22000 and later is Windows 11), the OS-reported CPU (not the process's, which
may be emulated, and not `SPARK_*_ARCH`), and on macOS the model (`sysctl hw.model`)
and memory. A machine-bound target matches only on its hardware. When both a
machine-bound and a plain target match, the machine-bound one wins. `--target` picks a
target by ID (`os/arch` or `os/arch@machine`). If this machine cannot be that target,
the run fails without running flows; use `--dry-run` to plan other targets.

### What runs

1. **Source:** uncommitted changes fail. The gate certifies a commit.
2. **Lint:** `bun run e2e:lint` over all of `e2e/`, including the manifest and budgets.
3. **Coverage:** `bun run e2e:coverage` over the registries and every gate flow (for
   all targets), with the required surface from `coverage`.
4. **Build:** the target's artifact exists and, if asked, its signature verifies.
5. **Flows:** the gate flows whose `platforms` include the target's platform, every
   matrix combination, run through the runner with every registered backend for that
   platform. The runner skips `manual: true` flows and runs the automated steps of
   `manual: partial` flows. Any failed or skipped blocking run fails the gate.
6. **Budgets** on a machine-bound target (see [Budgets](#budgets)).
7. **Sign-offs** for affected manual runs without a successful [GUI check](#visible-macos-checks) (see [Manual sign-offs](#manual-sign-offs)).
8. **Time budget** for the whole run.

The gate runs every check even after one fails, so one report lists every reason.
Flows don't run when there is no backend, no build, or this machine cannot be the
`--target`.

### Report

`report.json` has `version`, `verdict` (`PASS` or `FAIL`), `reasons` (`{ check, message }`: every
reason for FAIL), `warnings` (non-blocking failures), `suite`, `appId`, `startedAt`,
`durationMs`, `timeBudgetMs`, `host`, `target`, `machine`, `commit`, `dirty`, `build`
(`artifact`, `exists`, `signature`), `backends`, `coverage` (`required`, `covered`,
`problems`), `flows` (one per run ID: `status` is `passed`, `failed`, `skipped`,
`not-run`, `signed-off` or `unsigned`, plus `blocking`, `manual`, `failure`, `gui`, `signoff`),
`excluded` (flows for other platforms), `budgets` (one entry per measurement:
`metric`, `flow`, `value`, `baseline`, `limit`, `status`) and `run` (the runner's report
directory). `check` is one of `manifest`, `target`, `source`, `lint`, `coverage`,
`build`, `backend`, `flows`, `time-budget`, `budgets` or `signoffs`. The HTML page shows
the same and links to the runner's page.

### Budgets

`e2e/budgets.yaml` (schema: `e2e/schema/budgets.schema.json`) holds baselines per
reference machine:

```yaml
machines:
  macbook-air-m1-8gb:
    name: MacBook Air (M1, 2020), 8 GB, 60 Hz display
    model: MacBookAir10,1        # sysctl hw.model
    memoryGB: 8
budgets:
  - metric: startup.coldMs
    description: Cold launch to the first frame of the catalog
    better: lower                # lower | higher
    tolerance: 10%               # how much worse than the baseline still passes
    baselines: { macbook-air-m1-8gb: not-measured }   # a number once measured
    # blocking: false            # default true
    # flows: [flows/startup/**]  # default: every gate flow that records the metric
```

On a target with `machine: M`, each budget with a baseline for `M` is checked against
every value of its metric that a selected flow recorded. A value worse than the
baseline by more than `tolerance` fails. A blocking budget **fails closed**:
`not-measured` fails (the reason lists the values this run measured, so you can record
one), and so does a budget that no flow recorded. Budgets without a baseline for `M`
do not apply. Every machine with baselines needs a target in `gate.yaml`, and every
`targets[].machine` needs a machine here. Otherwise the gate fails with `manifest`.

To record a baseline, run the gate on the reference machine with the release build,
take the value from the reason or from `budgets` in `report.json`, and replace
`not-measured` with it in a reviewed change.

The Kitchen Sink reference machines are the MacBook Air (M1, 8 GB) for startup,
memory and 60 Hz frame rate (target `macos-14/arm64@macbook-air-m1-8gb`), and the
base 14-inch MacBook Pro for 120 Hz frame rate (target
`macos-27/arm64@macbook-pro-14-base`). No baselines are measured yet.

### Metrics

Backends record measurements with `context.metric(name, value)`. They appear in the
run report as `metrics: { name: [values…] }` on each flow result. Budgets refer to
these names, so backends use them for the performance commands (the driver backend does not implement them yet):

| Command | Metrics |
|---|---|
| `assertStartup` | `startup.coldMs`, `startup.firstPaintMs` |
| `assertMemory` | `memory.mb` |
| `assertFrames` | `frames.fps`, `frames.dropped` |
| `assertIdleCpu` | `cpu.idlePercent` |
| `measure` | `measure.<name>` (milliseconds) |

### Visible macOS checks

Use `bun run gate --gui --dry-run` to see which manual runs have a GUI check.
The default gate stays headless. With `--gui`, the gate runs each matching check
in a visible, ad hoc signed clone of the verified Kitchen Sink Release app. Run
this on a logged-in Mac with Accessibility already granted to the runner. It takes
focus. Never share the session with another foreground test. The menu checks
also require Screen Recording permission. The runner checks for existing
permissions and stops if they are missing.

| GUI check | What a pass proves |
| --- | --- |
| `second-instance` | A second launch exits, activates the original process and forwards the file, URL and argument once. |
| `popover` | The form opens at the button, accepts a comment and dismisses on an outside click. |
| `picker` | Cancelling the real open panel returns no assets. Selecting the disposable file copies its bytes into the clone's cache. |
| `menu-light`, `menu-dark` | The open Menu Audit popup has the requested brightness, a dash and a filled star with visible titles. Hidden sample is absent. |

AppKit draws menu bar popups in the login's appearance. The gate runs the matching
menu check and keeps the other appearance pending. Run the other probe in a login
with that appearance and verify the result before signing off that run. The checks
never change the system appearance or credit one measurement to both runs.

The menu probe measures just the clone's popup with ScreenCaptureKit and records
the dimensions and brightness in the gate report. It saves no screen images.

The four advisory flows tagged `native-dialog` use the same visible session
with `gate --gui`. To run the dialog folder on its own, use

```sh
bun run e2e:run e2e/flows/dialogs --native --gui --app "$APP"
```

Set `APP` to the Kitchen Sink Release bundle. The driver reads the app's
results and Accessibility operates the clone's About panel, alerts, prompt
fields and file panels. Keyboard events go only to the foreground clone.
Open and Save start in a fresh directory under the run's `tmp` folder. The
flow checks the exact returned paths and refuses to overwrite a file.

Without `--gui` the four macOS flows report that they need a visible session.
They remain non-blocking. The separate document picker sign-off runs only
through the gate or the standalone GUI checker.

Shift at launch, the SDK foreground and privacy flow, Dock attention and
notification consent and delivery still need a person.

The GUI runner looks up the complete run ID, including any appearance. In partial
flows it also requires the normal automated steps to pass. The gate records the
observations in `flows[].gui`. A GUI failure blocks the gate even if a sign-off
exists. A recorded human failure for the same target and commit still blocks
the gate. The runner never writes a human signature.

To diagnose individual checks without running the gate, pass the app bundle and
check names to `bun scripts/e2e/gui.ts`. For example, run
`bun scripts/e2e/gui.ts "$APP" second-instance popover safe-flag`. The diagnostic
checks `safe-flag` and `focus` leave Shift and System Settings alone and never
satisfy a sign-off. The forwarding check uses two real processes. Since private clones have no file or URL registrations,
a test-build hook delivers the inputs to the app delegate before launch completes.
The test verifies forwarding and activation, leaving Launch Services associations alone.

### Manual sign-offs

On macOS the gate warns about missing manual evidence when the flow and the
implementation it exercises are unchanged since the previous release tag.
The [review rules](../scripts/e2e/gate/manual.ts) also record five accepted gaps
for macOS 27 arm64 at `8dbdf0d6` after v0.0.11. Changes since that review
require fresh evidence for the affected flows. An advisory is not a sign-off.
Unmapped flows, missing history, dirty source and other platforms still require
evidence. Failed checks, failed sign-offs and invalid records still block.

For runs requiring evidence, flows with `manual: true` or `manual: partial`
without a passing GUI check need one sign-off per run ID for
this target and the commit under test. In a partial flow the runner records each
`manualStep` and any requested screenshot, then continues the automated checks.
Record the human result in
the manifest's `signoffs` file (schema
`e2e/schema/signoffs.schema.json`):

```yaml
signoffs:
  - flow: flows/menus/macos-items[appearance=dark]   # the run ID from the gate report
    target: macos-15/arm64
    commit: 0123456789abcdef0123456789abcdef01234567  # git rev-parse HEAD
    verdict: pass                                     # pass | fail
    by: Jane Doe
    at: 2026-10-10T14:03:00Z
    evidence: [artifacts/gate/manual/macos-items-dark.png]   # optional, must exist
    note: optional
```

A missing file, a missing or duplicated sign-off, `verdict: fail`, or missing evidence
fails the gate with `signoffs`.

### From a flows task

Your flow is a gate flow as soon as it is under `flows/`. Before you open a PR, run
`bun run gate --dry-run` to see it in the plan for your platform, and check that it is
blocking (the default). If it measures performance, record metrics through the driver
commands above. Ask for a budget in `e2e/budgets.yaml`, and leave it `not-measured`
until someone measures it on the reference machine.

## Editor support

`.vscode/settings.json` maps the schemas in `e2e/schema/` onto `e2e/flows`,
`e2e/subflows`, `e2e/checks`, `e2e/gate.yaml`, `e2e/budgets.yaml` and
`artifacts/gate/signoffs.yaml`. With the recommended
[YAML extension](https://marketplace.visualstudio.com/items?itemName=redhat.vscode-yaml)
(`redhat.vscode-yaml`), the editor validates flows against the schema as you type.
Some checks run only in the CLI: accelerator and regex syntax, `when.matrix` against
the header, the registry prefix and file name, and the lint rules. When the editor and
the CLI disagree, the CLI is right.

## Using the parser from code

```ts
import { parseFlow, parseSubflow, parseCheckRegistry, checkFlow } from "./scripts/e2e/format/parser.ts";

const flow = parseFlow(source, file);   // throws FlowFormatError with every located problem
flow.commands[0];                       // { name, args, when?, timeout?, location: { file, line, column } }
```

`args` is the canonical mapping: value and bare forms are expanded, and nested
commands become `FlowCommand` values. `checkFlow` returns `{ diagnostics, value }`
instead of throwing.

## Changing the format

The catalog in `scripts/e2e/format/commands.ts` is the single source. Each entry lists
the command's mapping keys (as JSON Schema), its value shorthand, and its `driver` and
`maestro` flags. After you edit it:

1. Run `bun run e2e:schema`. This regenerates `e2e/schema/*.json` and
   `docs/e2e-flow-commands.md`. A test fails if either drifts from the catalog.
2. Add the new command's forms to `tests/fixtures/e2e/subflows/all-forms.yaml`. A test
   requires every form of every command to appear in a fixture.
3. Run `bun run test tests/e2e-flow-format.test.ts`.
