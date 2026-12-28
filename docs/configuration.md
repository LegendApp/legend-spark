# Application configuration

`@legendapp/spark/config` exports `SparkConfig`, `SparkApplicationConfig`,
`SparkExpoProjectConfig`, `WindowConfiguration`, platform and capability options,
and typed readers. `toExpo` accepts untrusted JSON and validates Spark-owned settings;
its result has a required name, version, slug and `extra.spark`. General readers
also accept Expo configuration, so their optional fields must be checked before use.

## Spark-owned projects

Author `desktop.config.json`. The CLI prepares Expo's transport configuration from
this file; generated `app.json` is not a second source of truth. Multi-target
projects use the generated `app.config.js` resolver.

```json
{
  "projectId": "keep-the-generated-project-id",
  "name": "Editor",
  "version": "1.0.0",
  "platforms": ["macos"],
  "macos": { "bundleIdentifier": "com.example.editor" },
  "window": {
    "size": { "width": 1000, "height": 700 },
    "minSize": { "width": 500, "height": 300 },
    "restoreBounds": true
  }
}
```

`size`, `minSize` and `maxSize` use outer-frame logical dimensions, just like
runtime windows. Each size supplies width and height. Null min/max constraints use
the supported default range. Restoration constrains saved dimensions to current
limits. AppKit content background materials are explicitly
`window.macos.backgroundMaterial`; traffic lights are
`window.macos.titleBar.trafficLights`. Private flat native transport fields are not
accepted in public configuration. `window.windows` gives the main window [Spark's title
bar on Windows](api-window-contract.md#title-bar-on-windows) from its first frame, and takes
`titleBar.titleVisibility`, `menuBar` and `backdrop`. Windows rejects `window.macos` and
`titleBarStyle: "overlay"` before native startup, including in direct Expo configuration.

`macos.testDriverInRelease: true` compiles the in-app test driver into release builds too; Debug
builds always have it. It is off by default, and `spark build` then fails a release build that contains
driver code. Turn it on only for apps that the release gate drives and that are never distributed, such as
the Kitchen Sink ([test driver](test-driver.md#builds)).

Spark owns project identity, initial window settings, document associations,
update signing, helper bundles and desktop lifecycle policy. Expo owns its plugins
and mobile/web settings: put those under `expo`, or `expoByPlatform.<target>`.
Those objects retain Expo's model rather than a renamed Spark facade. Direct Expo
`extra.spark` settings use the same Spark validation; unknown keys reject, including
keys explicitly set to `undefined` in JavaScript configuration.

`macos.expoModules` (`"auto"`, `true` or `false`) controls how a production entry using
`@legendapp/spark/app-entry` registers the app on macOS. The default `"auto"` uses React Native's `AppRegistry`
when the production graph reaches no Expo package. In that case macOS Release builds also omit Expo pods
when no retained native package needs them. Set `true` to keep Expo or `false` to fail on reachable Expo imports.
See [App entry](runtimes.md#app-entry) and [Expo native modules](runtimes.md#expo-native-modules).

macOS Release builds also omit unused `react-native-worklets` automatically. Add it to `include` to keep it
for native code that Spark cannot detect. See [Worklets](runtimes.md#worklets).

`windows` holds what only Windows release builds need: `icon`, `publisher` and the `installer`'s `languages` and
`commandLineTools`. See [Windows installers](packaging.md#windows-installers).

`macos.lifecycle.mainWindow.glass` uses the plain React content view before macOS 26;
on macOS 26 and later it wraps content in the public `NSGlassEffectView`. Similarly,
the optional runtime `macos.startupSplitView` placeholder falls back to ordinary
window content when the native split-view backend is not included.

## Existing Expo projects

Keep Expo's configuration as the source of application name/version and compose it
with `withSparkExpo` from `@legendapp/spark/expo-config`. The desktop sidecar declares
`extends: "expo"`, project identity and supported platforms. It adds Spark's desktop
settings only in the selected desktop or shared development session. See
[adding desktop](add-desktop.md) for the complete setup recipe.

The JSON schema in `/schema.json` checks editor-visible structure. Runtime validation
also checks relationships such as size constraints, selected targets, helper paths
and update feed/key requirements. Tests reconcile schema keys with public types and
verify the native window transport independently.

## Metro and native discovery

All Metro helpers live under `/metro`; native discovery helpers live under `/native`.
Their inputs retain Expo/Metro and React Native CLI types. Removed `/expo-metro` and
`/universal` paths have no forwarding aliases.

For a **Spark-owned project**, `metroConfig` supplies defaults and integration:

```js
// metro.config.js — apply styling or other Metro wrappers to this result.
const { metroConfig } = require('@legendapp/spark/metro');
module.exports = metroConfig(__dirname);
// react-native.config.js
module.exports = require('@legendapp/spark/native').nativeConfig(__dirname);
```

For an **existing Expo project**, preserve its composition:

```js
// metro.config.js
const { getDefaultConfig, withSparkMetro } = require('@legendapp/spark/metro');
const config = getDefaultConfig(__dirname);
// Existing application customizations go here.
module.exports = withSparkMetro(config);
// react-native.config.js
const { withSparkNative } = require('@legendapp/spark/native');
module.exports = withSparkNative({ assets: ['./fonts'] }, __dirname);
```

`getDefaultConfig` follows Expo's options. `withSparkMetro` also accepts a promise
from an asynchronous config wrapper. `withDesktop(config, { runtimes?, watch? })`
is the lower-level composition helper for an already configured desktop Metro
instance. It is not needed in either ordinary recipe above. Other backend-specific
configuration belongs to the upstream tool; unknown Spark options reject.

## Package metadata

Application settings live in `desktop.config.json` or Expo's `extra.spark`, rather
than `package.json.spark`. The latter holds native-package metadata and patch
selection. Unknown metadata keys and malformed dependency lists reject during
package discovery. `spark.patches` maps the names of packages that Spark patches or [fixes](external-libraries.md#library-fixes) to booleans;
misspelled package names and nonboolean values reject before patch files change.

`nativeModules: true` is a native-package marker; codegen owns binding names.
Unused `pod`, `platforms`, and `windowsAdapter` metadata are not accepted. Retained
metadata, including generated patch receipts, is validated on every build, even
when native output can be reused. Unknown fields throw `SparkError` with
`E_UNSUPPORTED_OPTION`; malformed values throw `E_INVALID_ARGUMENT`.

### Precedence and inactive targets

Shared `expo` values are merged first, then `expoByPlatform[buildTarget]` overrides
them. Spark's canonical fields (including name, version, selected platforms and
`extra.spark`) take precedence over both. Other platform overrides remain inactive.
Valid `window.macos` configuration is retained but has no effect on Windows builds, nor
`window.windows` on macOS builds;
put shared portable settings in `window`. Runtime requests for a macOS capability
on Windows still reject `E_UNSUPPORTED_OPTION`.

For macOS window updates, portable chrome is applied first and explicit `macos`
fields replace the corresponding value, including `macos.level` over `alwaysOnTop`.
These overrides are intentional. Contradictions within one group, such as hidden
toolbars with supplied items or tint over `material: 'none'`, throw `SparkError`.
Unknown OS symbols and images reject instead of falling back to labels.
Known `spark.patches` selections apply only to matching installed libraries; an
inactive library or target does not make its patch selection an error.
