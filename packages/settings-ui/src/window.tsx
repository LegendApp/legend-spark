import { LegendList, type LegendListRef, type LegendListRenderItemProps } from "@legendapp/list/react-native";
import { SidebarSplitView, type SidebarSplitViewResizeEvent } from "@legendapp/spark-ui/src/appkit-split-view";
import { Sidebar, SidebarItem } from "@legendapp/spark-ui/src/sidebar";
import { SFSymbol } from "@legendapp/spark-ui/src/sf-symbol";
import { SparkError } from "@legendapp/spark-desktop-app/src/contracts";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, PlatformColor, StyleSheet, Text, View } from "react-native";
import { SettingsHeading, settingsTitleBarHeight } from "./heading";
import { childPages, useSettingsSelection, useSettingsWindow, type SettingsPageProps, type VirtualizedSettingsWindowProps } from "./pages";

const PAGE_SPACING = 36;
const PAGE_TITLE_OFFSET = PAGE_SPACING + StyleSheet.hairlineWidth;

export function VirtualizedSettingsWindow<PageId extends string = string>(props: VirtualizedSettingsWindowProps<PageId>) {
  if (Platform.OS !== "macos") throw new SparkError("E_UNSUPPORTED_PLATFORM", "Settings windows require macOS");
  const { appearance = "system", children, windowId, onError } = props;
  const pages = useMemo(() => childPages<PageId>(children), [children]);
  const { selected, requestSelection, revision } = useSettingsSelection(props, pages);
  const listRef = useRef<LegendListRef | null>(null);
  const pageIndex = pages.findIndex(page => page.id === selected);
  const { title, heading = title } = pages[pageIndex];
  const lastPageIndex = pages.length - 1;
  const anchoredEndSpace = useMemo(() => ({ anchorIndex: lastPageIndex, anchorOffset: lastPageIndex ? -PAGE_TITLE_OFFSET : 0 }), [lastPageIndex]);
  const { report, show } = useSettingsWindow(windowId, title, appearance, onError);
  const contentReady = useRef(false), splitReady = useRef(false);
  const showIfReady = useCallback(() => { if (contentReady.current && splitReady.current) show(); }, [show]);
  const onResize = useCallback((event: SidebarSplitViewResizeEvent) => {
    if (event.phase === "ready" && event.contentHeight > 0 && event.contentWidth > 0 && event.sidebarHeight > 0 && event.sidebarWidth > 0) {
      splitReady.current = true; showIfReady();
    }
  }, [showIfReady]);
  const markContentReady = useCallback(() => { contentReady.current = true; showIfReady(); }, [showIfReady]);
  const [hasLayout, setHasLayout] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [measureThrough, setMeasureThrough] = useState(0);
  const alwaysRender = useMemo(() => measureThrough ? { top: measureThrough } : undefined, [measureThrough]);
  const cancelJump = useRef<(() => void) | undefined>(undefined);
  const visiblePage = useRef<PageId | undefined>(undefined);
  const initialized = useRef(false);

  useEffect(() => {
    if (!hasLayout || (initialized.current && visiblePage.current === selected)) return;
    let frame: number;
    const cancel = () => {
      if (cancelJump.current !== cancel) return;
      cancelJump.current = undefined;
      cancelAnimationFrame(frame);
      setMeasureThrough(0);
    };
    const jumpWhenMeasured = () => {
      const list = listRef.current;
      if (!list) { report(new SparkError("E_UNAVAILABLE", "Settings list is not mounted")); cancel(); return; }
      const { sizeAtIndex } = list.getState();
      for (let index = 0; index <= pageIndex; index++) {
        if (sizeAtIndex(index) === undefined) {
          // A distant page and its predecessors may be outside LegendList's render window.
          setMeasureThrough(pageIndex + 1);
          frame = requestAnimationFrame(jumpWhenMeasured);
          return;
        }
      }
      visiblePage.current = undefined;
      // LegendList subtracts viewOffset from the item start. Skip the space and rule before the title.
      void list.scrollToIndex({ animated: initialized.current, index: pageIndex, viewOffset: pageIndex ? -PAGE_TITLE_OFFSET : 0, viewPosition: 0 })
        .then(() => { if (cancelJump.current === cancel) visiblePage.current = selected; })
        .catch(cause => { if (cancelJump.current === cancel) report(cause); })
        .finally(() => {
          if (cancelJump.current !== cancel) return;
          cancel();
          initialized.current = true;
          markContentReady();
        });
    };
    cancelJump.current = cancel;
    frame = requestAnimationFrame(jumpWhenMeasured);
    return cancel;
  }, [hasLayout, markContentReady, pageIndex, report, revision, selected]);

  const onScroll = useCallback(() => {
    const state = listRef.current?.getState();
    if (!state) return;
    setScrolled(state.scroll > 0);
    if (!initialized.current || cancelJump.current || state.start == null || state.start < 0) return;
    const paneTop = state.scroll - PAGE_TITLE_OFFSET + 0.5;
    let index = state.start;
    while (index > 0 && state.positionAtIndex(index) > paneTop) index--;
    while (index < pages.length - 1 && state.positionAtIndex(index + 1) <= paneTop) index++;
    const page = pages[index];
    if (page && visiblePage.current !== page.id) {
      visiblePage.current = page.id;
      requestSelection(page.id);
    }
  }, [pages, requestSelection]);

  const onScrollBeginDrag = useCallback(() => {
    if (initialized.current && cancelJump.current) {
      visiblePage.current = undefined;
      cancelJump.current();
    }
  }, []);

  return (
    <SidebarSplitView appearance={appearance} contentMinWidth={340} sidebarMinWidth={180} sidebarWidth={200} style={styles.fill}
      onResize={event => { if (event.contentWidth > 0) setHasLayout(event.contentHeight > 0); onResize(event); }} onError={report}
      sidebar={
        <Sidebar defaultRowHeight={30} contentInsetTop={66} selectedId={selected} style={styles.fill} onError={report}
          onSelectionChange={({ id }) => { if (id !== null && id !== selected) requestSelection(id as PageId); }}>
          {pages.map(({ id, title, icon }) => {
            const active = id === selected;
            const foreground = active ? PlatformColor("alternateSelectedControlTextColor") : PlatformColor("labelColor");
            return (
              <SidebarItem key={id} id={id} accessibilityLabel={title} onError={report}>
                <View pointerEvents="none" style={styles.sidebarRow}>
                  <View style={styles.sidebarIcon}>
                    <SFSymbol name={icon} size={16} color={active ? foreground : PlatformColor("secondaryLabelColor")} onError={report} />
                  </View>
                  <Text numberOfLines={1} style={[styles.sidebarLabel, { color: foreground }]}>{title}</Text>
                </View>
              </SidebarItem>
            );
          })}
        </Sidebar>
      }
      content={hasLayout ? (
        <View style={styles.fill}>
          <LegendList ref={listRef} data={pages} keyExtractor={pageKey} renderItem={renderPage} extraData={selected} anchoredEndSpace={anchoredEndSpace} alwaysRender={alwaysRender}
            contentContainerStyle={styles.listContent} contentInsetAdjustmentBehavior="never"
            onFirstVisibleItemChanged={onScroll} onScroll={onScroll} onScrollBeginDrag={onScrollBeginDrag} scrollEventThrottle={16} style={styles.fill} />
          <View pointerEvents="none" style={styles.titleBar}>
            {heading !== false && <View style={styles.page}><SettingsHeading title={heading} variant="page" /></View>}
            {scrolled && <View style={styles.titleBarRule} />}
          </View>
        </View>
      ) : null}
    />
  );
}

export { VirtualizedSettingsWindow as SettingsWindow };

const pageKey = (page: SettingsPageProps) => page.id;

function renderPage({ item, index, extraData: selected }: LegendListRenderItemProps<SettingsPageProps>) {
  const { id, heading = item.title, children } = item;
  return (
    <View style={styles.page}>
      {index > 0 && <View style={styles.pageRule} />}
      {index > 0 && id !== selected && heading !== false ? <SettingsHeading title={heading} variant="page" /> : <View style={styles.titleSpace} />}
      <View style={styles.pageBody}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  listContent: { paddingBottom: 20 },
  page: { alignSelf: "center", width: "100%", maxWidth: 760, paddingHorizontal: 20 },
  titleSpace: { height: settingsTitleBarHeight },
  titleBar: { position: "absolute", top: 0, left: 0, right: 0, height: settingsTitleBarHeight, backgroundColor: PlatformColor("windowBackgroundColor") },
  titleBarRule: { position: "absolute", bottom: 0, left: 0, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: PlatformColor("separatorColor") },
  pageRule: { marginTop: PAGE_SPACING, height: StyleSheet.hairlineWidth, backgroundColor: PlatformColor("separatorColor") },
  pageBody: { gap: 20 },
  sidebarRow: { flexDirection: "row", alignItems: "center", height: 30, gap: 10, paddingHorizontal: 10 },
  sidebarIcon: { width: 20, height: 20, alignItems: "center", justifyContent: "center" },
  sidebarLabel: { fontSize: 13, flexShrink: 1 },
});
