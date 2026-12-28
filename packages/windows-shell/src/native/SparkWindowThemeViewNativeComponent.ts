import { codegenNativeComponent, type HostComponent, type ViewProps } from "react-native";

interface NativeProps extends ViewProps {
  /** Colors by `PlatformColor` name, as JSON. */
  colors: string;
  dark: boolean;
  windowId: string;
}

/** A view whose content resolves `PlatformColor` with a window's own colors. Spark's text fields follow it too. */
export default codegenNativeComponent<NativeProps>("SparkWindowThemeView") as HostComponent<NativeProps>;
