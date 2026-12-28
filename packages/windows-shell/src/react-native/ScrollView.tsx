import { type ComponentProps, useContext, useLayoutEffect, useRef, useState } from "react";
import type { NativeScrollPoint, ScrollView as Instance } from "react-native";
import NativeScrollView from "@legendapp/spark/react-native-windows/Libraries/Components/ScrollView/ScrollView";
import useMergeRefs from "@legendapp/spark/react-native-windows/Libraries/Utilities/useMergeRefs";
import { HiddenPane } from "./HiddenPane";

interface Overflow { horizontal: boolean; vertical: boolean }
const replacing = (next: Overflow) => (last?: Overflow) => last?.horizontal === next.horizontal && last.vertical === next.vertical ? last : next;

/**
 * Metro puts this in place of React Native's `ScrollView`, whose native view gets its scroll bars wrong in two ways.
 *
 * It ignores a bar's setting until it has a size, and the setting only arrives before that, so hidden bars showed.
 * It hides a bar for good once the content fits, so a list that filled later had none.
 *
 * It does listen when a setting changes. This starts with the opposite, sets a bar's own after the first layout, and turns it off
 * and on again when the content fitted in between.
 *
 * Two of its events also mislead a list about its speed. A scroll event says that it happened at 0, so it gets the time it arrives. The end
 * of a drag, which each turn of the wheel sends, says where the content will come to rest, so it gets where the content is.
 *
 * In a pane that was hidden the native view is a new one, which starts at the top. This puts it back.
 */
function ScrollView({ onContentSizeChange, onLayout, onScroll, onScrollEndDrag, ref, showsHorizontalScrollIndicator = true, showsVerticalScrollIndicator = true, ...props }: ComponentProps<typeof NativeScrollView>) {
  const sizes = useRef({ contentHeight: 0, contentWidth: 0, height: 0, width: 0 });
  const frame = useRef(0);
  const offset = useRef<NativeScrollPoint>(undefined);
  const view = useRef<Instance>(null);
  const mergedRef = useMergeRefs(view, ref);
  const hidden = useContext(HiddenPane);
  useLayoutEffect(() => {
    if (!hidden && offset.current) view.current?.scrollTo({ ...offset.current, animated: false });
  }, [hidden]);
  const [overflow, setOverflow] = useState<Overflow>();
  const measured = (change: Partial<typeof sizes.current>) => {
    sizes.current = { ...sizes.current, ...change };
    const { contentHeight, contentWidth, height, width } = sizes.current;
    if (!width && !height) return;
    const horizontal = contentWidth > width;
    const vertical = contentHeight > height;
    setOverflow((last) => last && replacing({ horizontal: last.horizontal && horizontal, vertical: last.vertical && vertical })(last));
    cancelAnimationFrame(frame.current);
    // The native view has its new size by the next frame.
    frame.current = requestAnimationFrame(() => setOverflow(replacing({ horizontal, vertical })));
  };
  return (
    <NativeScrollView
      {...props}
      onContentSizeChange={(contentWidth, contentHeight) => {
        measured({ contentHeight, contentWidth });
        onContentSizeChange?.(contentWidth, contentHeight);
      }}
      onLayout={(event) => {
        const { height, width } = event.nativeEvent.layout;
        measured({ height, width });
        onLayout?.(event);
      }}
      onScroll={(event) => {
        offset.current = event.nativeEvent.contentOffset;
        const timed = event.nativeEvent as { timestamp?: number };
        if (!timed.timestamp) timed.timestamp = performance.now();
        onScroll?.(event);
      }}
      onScrollEndDrag={(event) => {
        if (offset.current) event.nativeEvent.contentOffset = offset.current;
        onScrollEndDrag?.(event);
      }}
      ref={mergedRef}
      showsHorizontalScrollIndicator={overflow ? showsHorizontalScrollIndicator && overflow.horizontal : !showsHorizontalScrollIndicator}
      showsVerticalScrollIndicator={overflow ? showsVerticalScrollIndicator && overflow.vertical : !showsVerticalScrollIndicator}
    />
  );
}
export default Object.assign(ScrollView, { Context: NativeScrollView.Context });
