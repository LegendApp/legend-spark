import { Platform } from "react-native";
import { defineScreens, lazyScreen } from "../../shell/registry";
import { WindowControls } from "./WindowControls";
import { WindowManager } from "./WindowManager";

// Ported from legend-apps' apps/test-kitchen-sink.
export default defineScreens("windows", [
  { id: "window-manager", title: "Window manager", titles: { ar: "مدير النوافذ" }, summary: "Open, resize, rename, blur (macOS) and close a child window; native window tabs with a collapsing toolbar search (macOS); main window frame and focus events.", summaries: { ar: "فتح نافذة فرعية وتغيير حجمها وإعادة تسميتها وإزالة التركيز عنها (macOS) وإغلاقها؛ وعلامات تبويب النوافذ الأصلية مع حقل بحث قابل للطي في شريط الأدوات (macOS)؛ وإطار النافذة الرئيسية وأحداث التركيز." }, component: WindowManager },
  { id: "window-controls", title: "Window controls", titles: { ar: "أزرار التحكم في النافذة" }, summary: "Hide and show the macOS traffic lights; fullscreen state.", summaries: { ar: "إخفاء أزرار الإغلاق والتصغير والتكبير في macOS وإظهارها؛ وحالة ملء الشاشة." }, component: WindowControls },
  { id: "safe-area", title: "Safe area", titles: { ar: "المنطقة الآمنة" }, summary: "react-native-safe-area-context on desktop: provider frame and insets from the window's NSView, SafeAreaView padding and the insets hook.", summaries: { ar: "‏react-native-safe-area-context على سطح المكتب: إطار المزوّد والحواف من NSView للنافذة، وحشوة SafeAreaView وخطاف الحواف." }, component: lazyScreen(() => require("./SafeAreaDemo").SafeAreaDemo) },
  // Only where they work, so the catalog on macOS stays as it is.
  ...(Platform.OS === "windows" ? [
    { id: "frame", title: "Title bar and toolbar", titles: { ar: "شريط العنوان وشريط الأدوات" }, summary: "A window whose title bar, menus and toolbar Spark draws, with the events of each item.", summaries: { ar: "نافذة يرسم Spark شريط عنوانها وقوائمها وشريط أدواتها، مع أحداث كل عنصر." }, component: lazyScreen(() => require("./WindowsFrame").WindowsFrame) },
  ] : []),
]);
