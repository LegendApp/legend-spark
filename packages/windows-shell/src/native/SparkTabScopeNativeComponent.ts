import { codegenNativeComponent, type HostComponent, type ViewProps } from "react-native";

interface NativeProps extends ViewProps {}

/** A dialog's card. Tab goes around inside it, and it takes the keyboard itself only until then. */
export default codegenNativeComponent<NativeProps>("SparkTabScope") as HostComponent<NativeProps>;
