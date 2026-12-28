// Spark's edits of the pinned React Native macOS and Expo autolinking. A reinstall brings the original files back, so every
// macOS build makes them, not only one that generates the Xcode project. Each edit leaves an edited file as it is and
// fails on contents it doesn't know.
const macOSEditedFiles = {
  "expo-modules-autolinking": ["build/utils.js"],
  "react-native-macos": [
    "React/Fabric/Surface/RCTFabricSurface.mm",
    "React/Views/RCTViewKeyboardEvent.m",
    "React/Views/RCTView.m",
    "React/Fabric/Mounting/ComponentViews/ScrollView/RCTScrollViewComponentView.mm",
    "ReactCommon/react/renderer/textlayoutmanager/platform/ios/react/renderer/textlayoutmanager/RCTAttributedTextUtils.mm",
    "React/Fabric/Mounting/ComponentViews/TextInput/RCTTextInputComponentView.mm",
    "Libraries/Text/TextInput/Multiline/RCTWrappedTextView.m",
    "React/Fabric/Mounting/ComponentViews/View/RCTViewComponentView.mm",
  ],
};

function prepareMacOSDependencies(root) {
  require("./autolinking.cjs").installAutolinkingPatch(root);
  require("./fabric-lifecycle.cjs").installSurfaceLifecyclePatch(root);
  require("./keyboard-events.cjs").installKeyboardEventsPatch(root);
  require("./rtl-scroll-view.cjs").installRTLScrollViewPatch(root);
  require("./rtl-text-alignment.cjs").installRTLTextAlignmentPatch(root);
  require("./rtl-text-input-alignment.cjs").installRTLTextInputAlignmentPatch(root);
  require("./text-input-accessibility.cjs").installTextInputAccessibilityPatch(root);
  require("./accessibility-state.cjs").installAccessibilityStatePatch(root);
}

module.exports = { macOSEditedFiles, prepareMacOSDependencies };
