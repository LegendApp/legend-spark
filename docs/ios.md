# Spark on iOS

The entries below run on iOS from the same imports as on the desktop, on React Native and Expo modules instead of Spark's native code. Metro picks their `.ios` files, so desktop bundles do not contain them. Everything else keeps reporting itself unavailable.

| Import | On iOS |
| --- | --- |
| `/app` | `getAppContext()` (needs `expo-application`; `projectId` is the bundle ID) and the `activate` and `deactivate` events. iOS never asks an app to quit, hide or relaunch, so those calls and `beforeQuit` reject. Save on `deactivate`. |
| `/app/documents` | Open requests, recent documents, reload watching and the document controller. There is no menu bar, so the controller ignores its menus. |
| `/files` | All of it except coordination, bookmarks, Quick Look, icons and the other desktop integrations. `revealInFileManager` opens a folder in Files and a file in the share sheet (needs `expo-sharing`). |
| `/dialogs` | Alerts, prompts and the document picker (needs `expo-document-picker`). Not the checkbox, accessory controls or the About panel. |
| `/context-menu` | An action sheet. The position has no effect. |
| `/system` | `appearanceChanged` and `displaysChanged`, and `preventSleep` for the display. |
| `/processes` | Only with a provider the app registers. See below. |
| `/fff` | `FileFinder.create` with `multiGrep`, in JavaScript. There is no index, so large folders take longer. The other methods reject. |
| `/ui/symbol`, `/ui/glass`, `/ui/search` | SF Symbols (needs `expo-symbols`), Liquid Glass on iOS 26 (needs `expo-glass-effect`) and a search field. |
| `/clipboard`, `/secure-storage`, `/links`, `/ui`, `/audio`, `/auth-session` | See [Expo API adapters](expo-api-adapters.md), [UI](ui.md), [audio](audio.md) and [authentication](auth-session.md). |

The named Expo packages are optional peers. Install the ones for the entries you use. A missing one reports `missing-module` or rejects with `E_MODULE_UNAVAILABLE`.

Windows, menus, trays, shortcuts, sidebars, split views and settings windows have no iOS version. Use your navigation library and phone layouts for those.

## Native project

Apps built with Xcode 27 must use scenes, and Expo SDK 55's template does not. When Spark owns the app's configuration (`desktop.config.json` without `"extends": "expo"`), prebuild adds a scene delegate that starts React Native and passes links, files and life-cycle events to the app delegate. It has one window. To use your own, declare `UIApplicationSceneManifest` in `expo.ios.infoPlist`, and Spark changes neither the Info.plist nor the app delegate. Apps that keep their Expo config need their own scene delegate until Expo's template has one.

## Files on a phone

An app reads and writes only its own container. Spark copies what the user picks or opens from another app into the Documents folder, because iOS ends access to the original. The same file picked again returns the copy already there. `isImportedCopy(path)` says whether changes miss the original, so you can tell the user.

`saveFileDialog` asks for a name and returns a path in Documents. Set `UIFileSharingEnabled` and `LSSupportsOpeningDocumentsInPlace` in the Info.plist to show that folder in the Files app.

iOS moves the container on every update, so a stored absolute path goes stale. Store the portable form:

```ts
import { fromSandboxPath, getDocumentsDirectory, toSandboxPath } from "@legendapp/spark/ios";

const stored = toSandboxPath(`${getDocumentsDirectory()}/Notes.md`); // sandbox:/Documents/Notes.md
const path = fromSandboxPath(stored);
```

`trash` moves items to `getTrashDirectory()`, where they stay for 30 days. `watch` reports the app's own writes at once and checks for other changes every two seconds while the app is active. A recursive watch looks for outside changes only when the app becomes active again.

## Files and programs elsewhere

`registerFileProvider(scheme, provider)` adds a location to `/files`, such as a server or a paired computer. Every file function then accepts and returns paths with that scheme, and `copy` and `move` work between locations.

```ts
import { registerFileProvider, registerProcessProvider } from "@legendapp/spark/ios";
import { copy, listEntries } from "@legendapp/spark/files";

const files = registerFileProvider("nas", nasFiles);
const [first] = await listEntries("nas:///projects");
await copy(first.path, `${getDocumentsDirectory()}/${first.name}`);
files.remove();
```

`registerProcessProvider(provider)` does the same for `/processes`. Without one, `getProcessAvailability()` reports `host-restriction`.

Both functions, and everything else in `/ios`, throw `E_UNSUPPORTED_PLATFORM` on other platforms.
