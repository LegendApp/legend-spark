const { applyRequiredPatch } = require("./native-patches.cjs");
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
  ],
};

function prepareMacOSDependencies(root) {
  applyRequiredPatch(root, "expo-modules-autolinking", "55.0.28");
  applyRequiredPatch(root, "react-native-macos", "0.83.2");
}

module.exports = { macOSEditedFiles, prepareMacOSDependencies };
