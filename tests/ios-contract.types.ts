// Checked by typecheck and never run. TypeScript always reads the desktop module's types, so each iOS module must keep
// every export and signature of the module it replaces.
type Matches<IOS extends Desktop, Desktop> = [IOS, Desktop];
export type Contract = [
  Matches<typeof import("../packages/file-system/src/index.ios"), typeof import("../packages/file-system/src/index")>,
  Matches<typeof import("../packages/documents/src/requests.ios"), typeof import("../packages/documents/src/requests")>,
  Matches<typeof import("../packages/processes/src/index.ios"), typeof import("../packages/processes/src/index")>,
  Matches<typeof import("../packages/fff/src/index.ios"), typeof import("../packages/fff/src/index")>,
  Matches<typeof import("../packages/desktop-app/src/ios/sandbox.ios"), typeof import("../packages/desktop-app/src/ios/sandbox")>,
  Matches<typeof import("../packages/desktop-app/src/native-app.ios"), typeof import("../packages/desktop-app/src/native-app")>,
  Matches<typeof import("../packages/ui/src/sf-symbol/index.ios"), typeof import("../packages/ui/src/sf-symbol/index")>,
  Matches<typeof import("../packages/ui/src/glass-effect-view/index.ios"), typeof import("../packages/ui/src/glass-effect-view/index")>,
  Matches<typeof import("../packages/ui/src/text-input-search/index.ios"), typeof import("../packages/ui/src/text-input-search/index")>,
];
