import type { HostComponent, ViewProps } from "react-native";
import { codegenNativeComponent } from "react-native";
import type { DirectEventHandler, Double, Int32, WithDefault } from "react-native/Libraries/Types/CodegenTypes";

export type SidebarSelectionChangeEvent = Readonly<{
  id: string;
  idsJson: string;
}>;

export type SidebarExpandedChangeEvent = Readonly<{
  expanded: boolean;
  id: string;
}>;

export type SidebarFileDropEvent = Readonly<{
  id: string;
  pathsJson: string;
  duplicate: boolean;
}>;

export type SidebarDoubleClickEvent = Readonly<{
  id: string;
}>;

export type SidebarPressStartEvent = Readonly<{
  id: string;
}>;

export type SidebarContextMenuEvent = Readonly<{
  altKey: boolean;
  ctrlKey: boolean;
  id: string;
  metaKey: boolean;
  pageX: Double;
  pageY: Double;
  shiftKey: boolean;
  x: Double;
  y: Double;
}>;

export type SidebarLayoutEvent = Readonly<{
  height: Double;
  width: Double;
}>;

export type SidebarRowLayoutEvent = Readonly<{
  width: Double;
}>;

export interface NativeProps extends ViewProps {
  allowsMultipleSelection?: boolean;
  collapsedIdsJson?: string;
  contentInsetTop?: Double;
  contextHighlightEnabled?: WithDefault<boolean, true>;
  contextMenuTargetId?: string;
  defaultRowHeight?: Double;
  fileDropEnabled?: boolean;
  itemsJson?: string;
  listStyle?: WithDefault<"sidebar" | "plain" | "inset", "sidebar">;
  onSidebarContextMenu?: DirectEventHandler<SidebarContextMenuEvent>;
  onSidebarDoubleClick?: DirectEventHandler<SidebarDoubleClickEvent>;
  onSidebarFileDrop?: DirectEventHandler<SidebarFileDropEvent>;
  onSidebarExpandedChange?: DirectEventHandler<SidebarExpandedChangeEvent>;
  onSidebarLayout?: DirectEventHandler<SidebarLayoutEvent>;
  onSidebarPressStart?: DirectEventHandler<SidebarPressStartEvent>;
  onSidebarRowLayout?: DirectEventHandler<SidebarRowLayoutEvent>;
  onSidebarSelectionChange?: DirectEventHandler<SidebarSelectionChangeEvent>;
  selectedIdsJson?: string;
  selectionRevision?: Int32;
}

export default codegenNativeComponent<NativeProps>("Sidebar") as HostComponent<NativeProps>;
