# Packaging an app

`spark package` makes the file you give to people: a signed and notarized ZIP on macOS, an [installer](#windows-installers) on Windows. The rest of this page is about macOS unless it says otherwise.

On macOS it builds a standalone release, signs it with your Developer ID Application identity, submits it to Apple for notarization, staples the ticket, and verifies the final ZIP. It writes the verified archive to `dist/`. It does not publish artifacts. Apps configured for updates also get a signed Sparkle feed; see [desktop updates](desktop-integrations.md#signed-application-updates).

In a newly created app:

```sh
npm run package
```

In an existing app that does not yet have the package script:

```sh
npx --no-install spark package
```

`npm run build` continues to produce an ad-hoc-signed standalone app for local testing. Packaging signs a staging copy and leaves that build output untouched.

## First-run setup

Install a Developer ID Application certificate and its private key through Xcode or Keychain Access. Packaging requires macOS, the native build prerequisites, and access to Apple's notarization service. Mac App Store signing is a separate, unsupported distribution target.

Interactive setup first lists available matching Developer ID signing certificates for selection, even when only one matches. It then lists saved notarization Keychain profiles, with separate options to enter an existing profile name or create one using Apple's interactive `notarytool store-credentials` command. Creation requires explicitly selecting the create option; pressing Enter never selects it. A signing certificate name is not automatically a notarization profile. If a profile is missing, spark returns to those options. Apple's tool handles secret input directly; spark does not capture it. Credentials are validated before a native build begins. Noninteractive runs still select the only matching certificate automatically and require an existing notarization profile.

Interactive selection keeps the remembered certificate as the default while
showing other available certificates. Explicit identity and team selectors still
filter the list.

Profile discovery uses Apple's Security framework to read
[profile name attributes](https://developer.apple.com/documentation/security/item-return-result-keys),
without requesting password data. It searches local Keychains and synchronized
profiles, or only `SPARK_SIGNING_KEYCHAIN` when specified. A discovery error stops
setup so an inaccessible Keychain is not presented as an empty list. Xcode's Swift
tool is used for this metadata query; no extra package is installed.

Repeat or change the setup with:

```sh
npx --no-install spark credentials
```

spark remembers the certificate fingerprint, team, and Keychain profile in `.spark/signing.json`. This file contains references, not private keys or passwords, and is ignored by Git. Secret values do not belong in `app.json`.

## CI and explicit credential selection

The same package command works without prompts when credentials are already installed and selected:

- `SPARK_DEVELOPER_ID_APPLICATION`: certificate fingerprint or full Developer ID Application identity name.
- `SPARK_TEAM_ID`: optional team filter.
- `SPARK_NOTARY_KEYCHAIN_PROFILE`: existing, validated notarization profile name.
- `SPARK_SIGNING_KEYCHAIN`: optional path to a keychain containing both the signing identity and notarization profile.

CI should import its signing identity into a temporary keychain and populate a notarization profile using Apple's tools. spark does not export certificates or store raw secrets in project files. Its command runner redacts password/token arguments and explicitly marked sensitive values from command logs, output, and errors.

Optional non-secret identity selectors can also be declared under `expo.extra.spark.signing.macos.identity` and `.teamId`. Environment variables take precedence over project selectors and remembered choices.

## Entitlements and native modules

Declare app capabilities in `expo.macos.entitlements`:

```json
{
  "expo": {
    "macos": {
      "entitlements": {
        "com.apple.security.network.client": true
      }
    }
  }
}
```

Native packages may declare requirements in their `package.json` under `spark.entitlements.macos`. CNG combines these requirements with the app's declarations. Arrays are combined; conflicting scalar requirements fail rather than silently dropping a requirement.

The framework owns the generated entitlements file. It does not inherit the desktop template's sandbox defaults. Custom config plugins should express entitlement requirements through the same app declarations or native-package metadata. Capabilities requiring provisioning-profile generation/embedding are not implemented by this packaging command.

Packaging resolves requirements from the release binary's actual native module set. An unused SDK module cannot contribute entitlements merely because it was present in an earlier development build. Distribution rejects enabled `get-task-allow`, disabled library validation, and unresolved Xcode variables.

For an embedded helper process, declare an exact bundle-relative target under `expo.extra.spark.signing.macos.entitlementsByPath`, for example:

```json
{
  "Contents/Helpers/Worker.app": {
    "com.apple.security.app-sandbox": true
  }
}
```

Unknown targets fail. Helpers use their own entitlements; libraries receive no process entitlements. Configure a helper's bundle instead of conflicting overrides on its main executable.

## Verify a macOS app

Packaging verifies the signed app before notarization and checks the app extracted from the final ZIP. It checks Developer ID, hardened runtime, the configured entitlements, Mach-O install names and runpaths, and bundle contents. Standalone apps must embed Hermes bytecode and may not ship source maps or debug build files. The Spark Runner retains the development runtime it needs to run client projects.

The source checkout exposes the same checks for a signed app.

```sh
bun run release:check <project-directory> <signed.app>
```

Use the project that built the app so the check can resolve its native module entitlements. Add `--probe` for a signed Kitchen Sink release. The probe waits for the embedded UI to start, checks that it ignored the decoy development server, and checks for unexpected sockets in the app process.

## Notarization and retries

The command saves the signed upload and submission ID under `.spark/packaging/`. It polls Apple for up to two minutes. If processing is still pending, it exits with code **2** and prints instructions to run `spark package` again. Unchanged inputs reuse the build and submission. A successful completed package exits with code **0**; failures exit with code **1**.

If Apple rejects the app, spark saves the notarization log and reports its path. Fix the reported issue and package a new build. Repeating an unchanged rejected submission does not upload it again.

If a connection drops before Apple returns the submission ID, spark records the uncertainty and will not submit the same artifact again automatically. Find the ID with `notarytool history`, then recover it with:

```sh
npx --no-install spark package --submission-id <submission-id>
```

Recovery checks the unique upload filename, and acceptance checks Apple's recorded SHA-256 against the exact uploaded ZIP. Keep the `.spark/packaging/` artifacts while a submission is pending. A changed staged app or upload is rejected. Spark can restore a missing or altered staged map from verified build output for the same app.

A release must not tell who built it. Release builds compile the app and its libraries with source paths relative to the app, and packaging stops before signing if any file still contains your home folder's path, listing the files. Usually that is a static library or helper compiled elsewhere: rebuild it with `-ffile-prefix-map` (C and C++) or `--remap-path-prefix` (Rust). Build services that set `CI` skip this check, because their account names nobody and prebuilt libraries often contain the same one.

After acceptance, spark staples a fresh final copy. The original signed upload stays immutable so an interrupted staple or validation can be retried safely. Final validation checks bundle metadata, the selected binary architecture, nested Developer ID signatures, signing team, hardened runtime, secure timestamps, exact entitlements, stapling, and Gatekeeper. The ZIP is extracted and validated again before it appears in `dist/`. Spark prints the path to the matching `.spark/packaging/<key>/main.jsbundle.map`, which resolves the release's `address at main.jsbundle:1:<offset>` stack frames. Keep it private because it contains the app's full JavaScript source. When retrying a package produced by Spark's earlier packaging flow, Spark validates the private map before removing any legacy map for that ZIP from `dist/`.

## Validation status

The orchestration is covered by simulated signing/notarization tests for pending, accepted, rejected, interrupted, and tampered-artifact cases. Signing order was also exercised with real Apple tools and ad-hoc signing on a copy of the local Hello World app. Generated entitlements were checked through a real expo-desktop prebuild.

A real Developer ID-signed, notarized distribution has not yet been submitted or validated. That acceptance check requires an explicitly selected signing identity and notarization profile. Public prebuilt distribution, provisioning profiles, Sparkle update signing, and publishing remain separate work.

See [Intel macOS targets](macos-intel.md) for architecture selection and dual-architecture Runner releases.

## Windows installers

Run the same command on Windows, on your own PC or in a virtual machine:

```powershell
npm run package
```

It makes a release build and one file that installs it, `dist/<slug>-<version>-<arch>-setup.exe`. The [native prerequisites](windows-slice.md#set-up-the-windows-machine) are those of development builds. `SPARK_WINDOWS_ARCH=x64` or `arm64` builds for the other processor; x64 apps also run on ARM64 PCs, more slowly.

**Installers are not signed yet.** Windows warns people who download one that its publisher is unknown, and Smart App Control may block it. Spark says so after each package.

### What the release build contains

`npm run build` leaves the app in `.spark/products/windows-<arch>/release/<Name>/`, and `spark open` starts it. The folder runs on any Windows 10 (2004) or 11 PC with that processor, without Metro, Visual Studio or a separate runtime:

- The program has the app's name, icon and version. The icon is `expo.icon`, or `windows.icon` (PNG or ICO) if Windows needs its own.
- JavaScript is compiled to Hermes bytecode, and native modules the app never imports are left out, as on macOS.
- Microsoft's C++ runtime is added where a file needs it. The build fails if a library is missing or for the wrong processor, because the app would still start on a PC with developer tools.
- The project's ID, name, version and window settings are fixed. Environment variables and `--spark-context` can't change them.
- The Windows App SDK's machine learning library is left out, with `onnxruntime.dll` and `DirectML.dll`, unless a native module links to it or names its classes.

As on macOS, packaging stops if a file still contains your home folder's path, and the matching source map stays in `.spark/packaging/<key>/main.jsbundle.map`. Keep it private.

Changing only JavaScript reuses the compiled native part. `--force` builds everything again.

### What the installer does

It installs for the current user in `%LOCALAPPDATA%\Programs\<Name>`, without asking for an administrator, and adds a Start menu entry and an optional desktop shortcut. All of it comes from `desktop.config.json`:

```json
{
  "scheme": "my-notes",
  "documentTypes": [
    { "name": "Note", "contentTypes": ["com.example.note"], "extensions": ["mynote"] }
  ],
  "helpers": {
    "notes": { "windows-x64": { "directory": "tools/x64", "executable": "notes.exe" } }
  },
  "windows": {
    "publisher": "Example Company",
    "installer": { "languages": ["en", "de", "pt-BR"], "commandLineTools": ["notes"] }
  }
}
```

- `documentTypes`: the app appears under "Open with" and in Settings > Default apps. It never makes itself the default. Windows knows files by `extensions`; Spark fills them in for common content types. A type with the content type `public.data` offers the app for every file.
- `scheme`: links with these schemes open the app.
- `windows.installer.languages`: Windows' own language selects one, and the first is the fallback. Available: `en`, `ar`, `bg`, `ca`, `cs`, `da`, `de`, `es`, `fi`, `fr`, `he`, `hu`, `is`, `it`, `ja`, `ko`, `lt`, `nb`, `nl`, `pl`, `pt`, `pt-BR`, `ru`, `sk`, `sl`, `sv`, `th`, `tr`, `uk`, `zh-Hans` and `zh-Hant`. The default is English.
- `windows.installer.commandLineTools`: these `helpers` become commands in new terminals.

A newer installer with the same `projectId` updates the app. It closes the running app first, which asks its quit guards, and swaps complete folders, so an update that fails leaves the old version working. `/VERYSILENT` installs without a window; if the app is open and won't quit, that ends with exit code 5 and changes nothing.

Uninstalling removes all of the above. It then asks whether to delete the app's settings, credentials and other data in Spark's folders too; a silent uninstall keeps them. Folders the app chose itself stay.

Spark makes the installer with [Inno Setup](https://jrsoftware.org/isinfo.php). It downloads one pinned version, checks its hash, and keeps it in `~/.spark/tools` without installing it. Inno Setup is free for commercial use too; its [license](https://jrsoftware.org/files/is/license.txt) asks for no notice in your app.
