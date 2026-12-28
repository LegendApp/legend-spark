import type { HostComponent, ViewProps } from "react-native";
import { codegenNativeComponent } from "react-native";
import type { DirectEventHandler, Double } from "react-native/Libraries/Types/CodegenTypes";

export type SidebarSplitViewResizeEvent = Readonly<{
  contentHeight: Double;
  contentWidth: Double;
  contentX: Double;
  contentY: Double;
  height: Double;
  inspectorHeight: Double;
  inspectorWidth: Double;
  inspectorX: Double;
  inspectorY: Double;
  isLayoutReady: boolean;
  isVertical: boolean;
  listHeight: Double;
  listWidth: Double;
  listX: Double;
  listY: Double;
  sidebarHeight: Double;
  sidebarWidth: Double;
  sidebarX: Double;
  sidebarY: Double;
}>;

export type SidebarSplitViewCollapsedChangeEvent = Readonly<{
  collapsed: boolean;
}>;

export interface NativeProps extends ViewProps {
  appearance?: string;
  contentTitlebarHeight?: Double;
  contentTitlebarMaterial?: string;
  contentTitlebarOverlayColor?: string;
  contentTitlebarOverlayOpacity?: Double;
  contentGlassTintColor?: string;
  contentGlassTintOpacity?: Double;
  contentGlassUnderSidebar?: boolean;
  sharedGlassTintColor?: string;
  sharedGlassTintOpacity?: Double;
  contentMinWidth?: Double;
  dividerColor?: string;
  dividerColorDark?: string;
  hasInspector?: boolean;
  hasList?: boolean;
  inspectorCollapsed?: boolean;
  inspectorMinWidth?: Double;
  inspectorWidth?: Double;
  listMinWidth?: Double;
  listWidth?: Double;
  onInspectorCollapsedChange?: DirectEventHandler<SidebarSplitViewCollapsedChangeEvent>;
  onSidebarCollapsedChange?: DirectEventHandler<SidebarSplitViewCollapsedChangeEvent>;
  onSplitViewDidResize?: DirectEventHandler<SidebarSplitViewResizeEvent>;
  sidebarCollapsed?: boolean;
  sidebarMinWidth?: Double;
  sidebarTitlebarOverlayColor?: string;
  sidebarTitlebarOverlayOpacity?: Double;
  sidebarWidth?: Double;
  startupPending?: boolean;
}

export default codegenNativeComponent<NativeProps>("SidebarSplitView") as HostComponent<NativeProps>;
