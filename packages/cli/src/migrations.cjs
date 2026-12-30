// @ts-check
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { createMigrationContext, resolveDependency } = require('./migration-helpers.cjs');

const skillPath = 'node_modules/@legendapp/spark/skills/spark/SKILL.md';
const start = '<!-- spark:skill:start -->';
const end = '<!-- spark:skill:end -->';
const pointer = `${start}\nFrom the app root, read [Spark's app development skill](${skillPath}) before working on this app.\nThe installed Spark version owns these instructions; do not copy them here.\n${end}`;
const claudePointer = `---\nname: spark\ndescription: Develop, build, diagnose, or upgrade a Legend Spark desktop app.\n---\n\n${pointer}\n`;

/** @param {string} source */
function mergePointer(source) {
  const first = source.indexOf(start);
  const last = source.indexOf(end);
  if (first === -1 && last === -1) return source + (source ? (source.endsWith('\n') ? '\n' : '\n\n') : '') + pointer + '\n';
  if (first === -1 || last < first || source.indexOf(start, first + start.length) !== -1 || source.indexOf(end, last + end.length) !== -1) {
    throw new Error('Malformed Spark skill markers. Repair the spark:skill section, then run spark upgrade.');
  }
  return source.slice(0, first) + pointer + source.slice(last + end.length);
}

/** @param {import('./migration-helpers.cjs').MigrationContext} context */
function planPointers(context) {
  const edits = ['AGENTS.md', 'CLAUDE.md'].map(name => {
    const file = name;
    const before = context.readFile(file) ?? '';
    return { file, before, after: mergePointer(before) };
  });
  const file = '.claude/skills/spark/SKILL.md';
  const before = context.readFile(file) ?? '';
  // A pre-existing user skill keeps its frontmatter and instructions.
  edits.push({ file, before, after: !before || before === claudePointer ? claudePointer : mergePointer(before) });
  for (const { file, before, after } of edits) {
    if (before === after) continue;
    context.writeFile(file, after);
  }
}

/** @param {string} root */
function refreshPointers(root) {
  const changes = new Map();
  planPointers(createMigrationContext(root, '', changes, []));
  writeChanges(root, [...changes.values()]);
}

/** @param {import('./migration-helpers.cjs').MigrationContext} context */
function upgradeWindowConfig(context) {
  for (const file of ['desktop.config.json', 'app.json']) {
    context.editJson(file, /** @param {{ window?: import('./migration-helpers.cjs').JsonObject; expo?: { extra?: { spark?: { window?: import('./migration-helpers.cjs').JsonObject } } } }} config */ config => {
      const options = file === 'desktop.config.json' ? config.window : config.expo?.extra?.spark?.window;
      if (!options) return;
      if (typeof options !== 'object' || Array.isArray(options)) { context.manualStep(`Repair window configuration in ${file}; expected an object.`, 'configuration'); return; }
      for (const [nested, width, height] of [['size', 'width', 'height'], ['minSize', 'minWidth', 'minHeight'], ['maxSize', 'maxWidth', 'maxHeight']]) {
        if (!(width in options) && !(height in options)) continue;
        if (typeof options[width] !== 'number' || typeof options[height] !== 'number' || options[nested] !== undefined) {
          context.manualStep(`Merge legacy ${width}/${height} into window.${nested} in ${file}; incomplete or conflicting dimensions need review.`, 'configuration');
        } else {
          options[nested] = { width: options[width], height: options[height] };
          delete options[width]; delete options[height];
        }
      }
      if ('restoreFrame' in options) {
        if ('restoreBounds' in options && options.restoreBounds !== options.restoreFrame) context.manualStep(`Resolve window.restoreFrame/restoreBounds in ${file}.`, 'configuration');
        else { options.restoreBounds = options.restoreFrame; delete options.restoreFrame; }
      }
      for (const [legacy, nested] of [['material', 'backgroundMaterial'], ['trafficLights', 'titleBar']]) {
        if (!(legacy in options)) continue;
        const macos = /** @type {import('./migration-helpers.cjs').JsonObject} */ (options.macos ?? {});
        if (typeof macos !== 'object' || Array.isArray(macos) || macos[nested] !== undefined) context.manualStep(`Merge window.${legacy} into window.macos.${nested} in ${file}.`, 'configuration');
        else {
          macos[nested] = legacy === 'trafficLights' ? { trafficLights: options[legacy] } : options[legacy];
          options.macos = macos; delete options[legacy];
        }
      }
    });
  }
}

// Keep released migration versions fixed. New steps must be idempotent; only
// steps that preserve user configuration and need no install may run at startup.
/** @type {import('./migrations.cjs').Migration[]} */
const migrations = [
  {
    version: '0.0.1-next.3', automatic: false, breaking: true,
    apply(context) {
      upgradeWindowConfig(context);
      context.replaceImport('@legendapp/spark/message-dialog', '@legendapp/spark/dialogs');
      context.replaceImport('@legendapp/spark/expo-metro', '@legendapp/spark/metro');
      context.manualStep('Review next.3 API contracts: dialogs/files, windows, registrations, settings, menus, shortcuts, processes, links, audio, notifications, updates, UI, removed universal tooling, and native lifecycle. Adapt arguments, results and cleanup; rebuild custom native modules.');
    },
  },
  { version: '0.0.1-next.4', automatic: true, apply(context) {
    planPointers(context);
    context.manualStep('If the app uses a custom runtime, rebuild it for next.4 native dependency patches; review production module selection and affected SidebarSplitView/Windows native flows.');
  } },
  { version: '0.0.2', automatic: false, breaking: true, apply(context) {
    context.manualStep('Spark now targets Expo SDK 55 and React Native 0.83 (React 19.2). spark upgrade moves the SDK-pinned Expo, React and React Native versions; align any other Expo modules your app depends on with SDK 55, review Expo SDK 55 and React Native 0.83 changes your app code relies on, then run spark doctor and rebuild custom runtimes.');
    context.manualStep('Apps importing @legendapp/spark/markdown, /html, /webview or /sqlite must add the corresponding optional backend to app dependencies. See the linked upgrade notes for library names and version pins; run spark doctor and rebuild custom runtimes.');
    context.manualStep('@legendapp/spark/camera was removed. Install the camera libraries in your app; see the linked upgrade notes for exact version pins. Import camera APIs directly from react-native-vision-camera, and NitroImage / Image from react-native-nitro-image. Spark still applies its version-pinned native patches automatically when your app depends on these libraries. Rebuild custom runtimes.');
  } },
  { version: '0.0.3', automatic: false, breaking: true, apply(context) {
    context.manualStep('Apps using the default macOS react-native-mmkv@4.3.2 store must plan data migration from ~/Documents/mmkv to ~/Library/Application Support/<Spark namespace>/mmkv before deployment. Existing files are not moved automatically and the old folder can contain other apps\' data. Back up the store, preserve IDs and encryption keys, and validate values and relaunch persistence; see the linked upgrade notes.');
  } },
  { version: '0.0.4', automatic: false, breaking: true, apply(context) {
    context.manualStep('Quit older builds, back up macOS file/MMKV data, keep bundle identifiers stable, and rebuild custom hosts. First launch automatically migrates owned legacy data to ~/Library/Application Support/<bundle id>/Spark; ambiguous sources and IO errors stop startup. Review any reported conflict without overwriting data, then verify file/MMKV values and relaunch persistence; see the linked upgrade notes.');
  } },
  { version: '0.0.5', automatic: false, breaking: true, apply(context) {
    context.manualStep('For macOS settings windows, replace @legendapp/spark/settings/window with @legendapp/spark/ui/settings, install @legendapp/list if missing, and migrate the pages and rows to the new JSX API. See the linked upgrade notes and verify the settings window after rebuilding custom macOS hosts.');
  } },
  { version: '0.0.6', automatic: false, breaking: true, apply(context) {
    context.manualStep('For macOS settings windows, upgrade @legendapp/list to 3.3.4 or later and review the new in-pane SettingsPage heading. Set heading={false} on pages that already render their own heading. See the linked upgrade notes.');
  } },
  { version: '0.0.7', automatic: false, breaking: true, apply(context) {
    context.manualStep('For macOS settings windows, upgrade @legendapp/list to 3.7.3 or later. Page jumps use Legend List\'s updated handling of temporary render pins. See the linked upgrade notes.');
    context.manualStep('createSettingsWindowOptions() now hides native titlebar text by default. The in-pane SettingsPage heading carries the title. Pass { macos: { titleBar: { titleVisibility: "visible" } } } to keep showing the native title. See the linked upgrade notes.');
  } },
  { version: '0.0.11', automatic: false, breaking: true, apply(context) {
    context.manualStep('For macOS Release apps using default MMKV storage, quit the app and back up both <bundle id>/mmkv and <bundle id>/Spark/mmkv under ~/Library/Application Support. If the first contains live data, plan a migration before deployment. Preserve IDs, keys and companion files, resolve conflicts and verify values after relaunch. Spark does not move these stores automatically.');
  } },
  { version: '0.0.12', automatic: true, apply(context) {
    context.manualStep('Before building, move the old node_modules aside and reinstall from the updated lockfile at the workspace root. Earlier Spark versions modified installed files, including expo-font and expo-keep-awake. Reusing them can carry desktop patches into mobile builds.');
  } },
];

/** @param {string} root */
function installedSparkVersion(root) {
  const file = createRequire(path.join(root, 'package.json')).resolve('@legendapp/spark/package.json');
  return JSON.parse(fs.readFileSync(file, 'utf8')).version;
}

/** @type {typeof import('./migrations.cjs').planMigrations} */
function planMigrations(root, version, { automatic = false, fromVersion } = {}) {
  const { compare, valid } = createRequire(resolveDependency(root, 'npm/package.json'))('semver');
  const receipt = createMigrationContext(root, version, new Map(), []).readFile('.spark/version');
  const previous = receipt === null ? fromVersion : receipt.trim();
  if (!valid(version) || (previous !== undefined && (!valid(previous) || compare(previous, version) > 0))) {
    throw new Error(`Spark project version ${previous ?? '(unrecorded)'} cannot migrate to ${version}. Run spark upgrade.`);
  }
  const pending = migrations.filter(step => (!previous || compare(step.version, previous) > 0) && compare(step.version, version) <= 0).sort((a, b) => compare(a.version, b.version));
  if (automatic && pending.some(step => !step.automatic)) throw new Error('Spark has pending migrations. Run spark migrate --dry-run, then spark migrate to apply at the installed version. Run spark upgrade if an install or configuration changes are required.');
  const changes = new Map();
  /** @type {import('./migration-helpers.cjs').ManualStep[]} */
  const manualSteps = [];
  for (const step of pending) step.apply(createMigrationContext(root, step.version, changes, manualSteps));
  // npm retains file: resolutions when the registry version is the same. Only
  // invalidate Spark-generated archives during an upgrade that will run install.
  if (!automatic && fromVersion !== undefined && fromVersion !== version) {
    const context = createMigrationContext(root, version, changes, manualSteps);
    context.editJson('package-lock.json', lock => {
      const packages = /** @type {Record<string, {resolved?: string}>} */ (lock.packages);
      for (const [key, entry] of Object.entries(packages ?? {})) {
        const name = key.split('node_modules/').pop();
        if (!name || !['@react-native-runtimes/core', 'react-native-nitro-modules', 'expo-audio', '@op-engineering/op-sqlite', 'react-native-webview'].includes(name)) continue;
        const prefix = 'file:spark-packages/' + name.replace(/^@/, '').replace('/', '-') + '-';
        if (entry.resolved?.startsWith(prefix) && /^[a-f0-9]{64}\.tgz$/.test(entry.resolved.slice(prefix.length))) delete packages[key];
      }
    });
  }
  planPointers(createMigrationContext(root, version, changes, manualSteps));
  if (manualSteps.length) {
    const context = createMigrationContext(root, version, changes, manualSteps);
    const notesFile = '.spark/upgrade-notes.md';
    let notes = context.readFile(notesFile) ?? '# Spark upgrade manual steps\n\nComplete these steps using the installed version notes. Keep this file until reviewed.\n';
    for (const step of manualSteps) {
      const entry = `- [ ] [${step.version}](../${step.notes}): ${step.message}`;
      if (!notes.replaceAll('- [x]', '- [ ]').includes(entry)) notes += '\n' + entry + '\n';
    }
    context.writeFile(notesFile, notes);
  }
  return { previous, version, versions: pending.map(step => step.version), changes: [...changes.values()].filter(change => change.before !== change.after), manualSteps };
}

/** @param {string} root @param {import('./migration-helpers.cjs').FileChange[]} changes */
function writeChanges(root, changes) {
  const context = createMigrationContext(root, '', new Map(), []);
  for (const change of changes) {
    if (context.readFile(change.file) !== change.before) throw new Error(`Migration input changed: ${change.file}. Run spark upgrade again.`);
  }
  for (const { file, after } of changes) {
    const destination = path.join(root, file);
    if (after === null) fs.unlinkSync(destination);
    else {
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      const temporary = `${destination}.${process.pid}.tmp`;
      fs.writeFileSync(temporary, after);
      fs.renameSync(temporary, destination);
    }
  }
}

/** @type {typeof import('./migrations.cjs').applyMigrationPlan} */
function applyMigrationPlan(root, plan, recordVersion = true) {
  writeChanges(root, plan.changes);
  if (recordVersion) recordProjectVersion(root, plan.version);
}

/** @type {typeof import('./migrations.cjs').recordProjectVersion} */
function recordProjectVersion(root, version) {
  const context = createMigrationContext(root, version, new Map(), []);
  const file = path.join(root, '.spark/version');
  if (context.readFile('.spark/version') === version + '\n') return;
  // Record only successful migrations. A failed/partial attempt is safe to retry.
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, version + '\n');
  fs.renameSync(temporary, file);
}

/** @type {typeof import('./migrations.cjs').migrateProject} */
function migrateProject(root, version, automatic = true, options = {}) {
  const plan = planMigrations(root, version, { ...options, automatic });
  applyMigrationPlan(root, plan);
  return plan.versions;
}

/** @type {typeof import('./migrations.cjs').printMigrationPlan} */
function printMigrationPlan(plan) {
  console.log(`Migrations: ${plan.versions.join(' → ') || '(none pending)'}`);
  for (const change of plan.changes) console.log(`  ${change.after === null ? 'Delete' : change.before === null ? 'Create' : 'Edit'} ${change.file}`);
  for (const step of plan.manualSteps) console.log(`Manual step (${step.version}): ${step.message}\n  See ${step.notes}`);
  console.log('Review .spark/upgrade-notes.md for outstanding manual steps after upgrading.');
}

module.exports = { pointer, claudePointer, mergePointer, refreshPointers, migrations, installedSparkVersion, migrateProject, planMigrations, applyMigrationPlan, recordProjectVersion, printMigrationPlan };
