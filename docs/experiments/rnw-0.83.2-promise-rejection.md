# Native promise rejections in React Native Windows 0.83.2

[This patch](rnw-0.83.2-promise-rejection.patch) targets the React Native Windows repository root. In `vnext/Microsoft.ReactNative/TurboModulesProvider.cpp`, the rejection callback constructs an Error and copies the native fields onto it, then passes the original object to reject. Pass the populated Error for object payloads and preserve primitive rejection reasons.

Spark's Expo Desktop template links Microsoft.ReactNative from NuGet. Applying this diff to the npm package alone leaves the shipped DLL unchanged. Keep this patch out of the app patch registry until the runtime build consumes it.

## Verify a replacement runtime

Build Microsoft.ReactNative with the patch, load that DLL in a Windows app and remove only the TurboModuleRegistry hunk from Spark's Windows patch. Keep the component fixes. Verify the bundle uses the stock registry. With the file system module installed, read a nonexistent file and check the rejection.

```js
const files = TurboModuleRegistry.getEnforcing("NativeDesktopFileSystem");
try {
  await files.call("readText", JSON.stringify({ path: "C:/missing-spark-probe/file.txt" }));
  throw new Error("Expected the file to be absent");
} catch (error) {
  if (!(error instanceof Error) || !error.stack || !error.message || error.code !== "E_NOT_FOUND") throw error;
}
```

Run this on ARM64 and x64 before dropping the JavaScript workaround. A standalone Hermes check of the C++ callback covers the conversion only.
