# Files, workspace search, dialogs and drag and drop

Exports: `@legendapp/spark/files`, `/fff`, `/dialogs`, `/drag-drop`, `/ios`.

## Where data goes

- Use `getDirectory('data' | 'cache' | 'temp')` for app-owned storage. On macOS `data` is under `~/Library/Application Support/<bundle id>/Spark`; Spark's settings and SQLite use the same place. Do not write app data to `~/Documents` or next to the app bundle.
- Third-party storage libraries Spark patches (MMKV, Nitro SQLite, Release Profiler) are also moved to the app's Application Support or Caches folder; see [library-compat.md](library-compat.md).

## Files (`/files`)

- All IO is async. Paths are absolute native paths; local `file://` URLs are accepted and decoded once. Don't hand-encode spaces or `%`.
- Binary IO uses `Uint8Array` (`readBytes`/`writeBytes`), never base64. Use `readChunks`/`writeChunks`/`openFile` for large files.
- Whole-file writes are atomic. `writeTextIfUnchanged(path, previous, next)` returns `{ written: false }` on conflict.
- `remove` is non-recursive by default and succeeds when the path is absent; `mkdir` is recursive by default. `copy`/`move` reject an existing destination unless `{ overwrite: true }`. Prefer `trash` for user-visible deletes; pass `expectedIdentity: (await stat(path)).identity` when the user confirmed first, so a file replaced meanwhile stays.
- `listEntries` is `list` plus each entry's `type`; use it for file trees instead of a `stat` per entry.
- `watch` notifications mean "re-read"; they are not an exact change log. Remove watches when done.
- `scanFiles` (macOS) enumerates large trees in batches with `AbortSignal` support.
- Writes reject with `E_READ_ONLY` on a read-only volume and `E_NO_SPACE` when it is full. `readText`/`readBytes`/`writeText`/`writeBytes`/`copy`/`move`/`remove` take `coordinated: true` for an `NSFileCoordinator` claim (macOS).
- OS integration, each with its own `get*Availability()`: security-scoped bookmarks (`createBookmark`, `withBookmarkAccess`; always close access), Full Disk Access status, open with, file icons and thumbnails (PNG bytes), Quick Look, extended attributes, quarantine and disk space. See `docs/files.md` in the Spark repository for platform details.

```ts
import { getDirectory, list, mkdir, readText, writeText } from '@legendapp/spark/files';

const directory = `${await getDirectory('data')}/notes`;
await mkdir(directory);
await writeText(`${directory}/first.md`, '# Hello');
for (const entry of await list(directory)) console.log(entry.name, await readText(entry.path));
```

## Dialogs (`/dialogs`)

- `openFileDialog` / `saveFileDialog` return `{ canceled: true }` or the paths; always check `canceled`. Filters are extensions without dots. Omit filter `name` on macOS (names reject there); nonempty filters reject for directory-only selection. `macos` dialog options reject on other targets.
- A direct `expo-document-picker` import (declared in the app) also works on macOS: Spark redirects `getDocumentAsync` to this open panel and copies picks into the app's Caches unless `copyToCacheDirectory: false`. Unsupported MIME filters and options reject.
- Pass `windowId` to attach as a sheet to that window; omit it for an app-modal dialog.
- `showMessage` returns the chosen button ID (`null` on dismissal); `confirm` and `showPrompt` cover the common cases. Put `destructive: true` on a button that deletes or discards (or on `confirm`): red on macOS and iOS, a normal button on Windows. `showAboutPanel` shows the standard About panel. On Windows these are drawn in the window that `windowId` names, or in the front one.

```ts
import { openFileDialog } from '@legendapp/spark/dialogs';
import { readText } from '@legendapp/spark/files';

const result = await openFileDialog({ windowId: 'main', filters: [{ extensions: ['md'] }] });
if (!result.canceled) console.log(await readText(result.paths[0]!));
```

## Drag and drop (`/drag-drop`)

One `DragDropView` is both source and destination. Built-in payloads: `files` (absolute paths), `text`, `urls`; custom data uses lowercase MIME names you opt into with `acceptedTypes`. Source-enabled views own the mouse gesture, so use a dedicated drag handle instead of wrapping interactive controls. A drop's `accepted: true` is OS negotiation, not proof your app persisted anything; a `move` means you delete the source yourself. File promises are not implemented.

Set `dragPreview="snapshot"` on a source to show its visible contents on macOS. Windows uses its standard system preview.

```tsx
import { DragDropView } from '@legendapp/spark/drag-drop';
import { Text } from 'react-native';

declare function importFiles(paths: string[]): void;

export const DropZone = () => (
  <DragDropView onDrop={({ files }) => files && importFiles([...files])} onError={console.error}>
    <Text>Drop files here</Text>
  </DragDropView>
);
```

## Workspace search (`/fff`)

Import `FileFinder` from `@legendapp/spark/fff`. The index is for macOS; Windows and
iOS have only `multiGrep`, in JavaScript, and the other methods reject. Build a custom
runtime and keep one finder per open workspace.

`create()` waits up to 120 seconds for initial file discovery and rejects on timeout.
Content indexing continues in the background. Pass `waitForScan: false` to get
the finder early, read `getScanProgress()` and call `waitForScan()` before relying
on complete results. Use `waitForIndexReady()` before changing index layers.

```ts
import { FileFinder } from "@legendapp/spark/fff";

async function search(basePath: string, query: string) {
  const finder = await FileFinder.create({ basePath });
  try {
    const files = await finder.fileSearch(query, { pageSize: 20 });
    const content = await finder.grep(query, { mode: "plain", pageSize: 30 });
    return { files, content };
  } finally {
    await finder.close();
  }
}
```

For live search, call `cancelSearches()` before submitting a new query, handle
cancellation rejections and ignore stale responses. Pass `nextCursor` as `cursor`
to continue grep with the same query. Highlight offsets count UTF-8 bytes.
Await `waitForWatcher()` before edits and use `watch` to refresh visible results.

## Platforms

macOS: all. Windows (dev builds): files, dialogs and drag-drop have backends; `scanFiles` and dialog accessory controls are macOS-only; `/fff` has only `multiGrep`. iOS: `/files` and `/dialogs` work inside the app's container, except coordination, bookmarks, Quick Look, icons, the dialog checkbox and accessory controls; picked files are copied into Documents, and stored paths need `toSandboxPath` from `/ios`. Android/web: not covered; use Expo FileSystem / DocumentPicker there.
