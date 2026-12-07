#pragma once
#import <AppKit/AppKit.h>
#import <CoreGraphics/CoreGraphics.h>

// AppKit screen frames are already logical units, with an upward-positive Y axis.
static inline NSDictionary *SparkLogicalBounds(NSRect frame, NSRect screen, NSString *displayId) {
  return @{ @"displayId": displayId, @"x": @(NSMinX(frame) - NSMinX(screen)), @"y": @(NSMaxY(screen) - NSMaxY(frame)), @"width": @(NSWidth(frame)), @"height": @(NSHeight(frame)) };
}
static inline NSRect SparkAppKitFrame(NSDictionary *bounds, NSRect screen) {
  const CGFloat height = [bounds[@"height"] doubleValue];
  return NSMakeRect(NSMinX(screen) + [bounds[@"x"] doubleValue], NSMaxY(screen) - [bounds[@"y"] doubleValue] - height, [bounds[@"width"] doubleValue], height);
}
static inline NSString *SparkScreenId(NSScreen *screen) { return [screen.deviceDescription[@"NSScreenNumber"] stringValue]; }
static inline NSScreen *SparkPrimaryScreen(void) {
  for (NSScreen *screen in NSScreen.screens) if ([screen.deviceDescription[@"NSScreenNumber"] unsignedIntValue] == CGMainDisplayID()) return screen;
  return NSScreen.screens.firstObject;
}
static inline NSScreen *SparkScreenWithId(NSString *identifier) {
  for (NSScreen *screen in NSScreen.screens) if ([SparkScreenId(screen) isEqual:identifier]) return screen;
  return nil;
}
static inline NSScreen *SparkOwningScreen(NSRect frame) {
  NSScreen *best = SparkPrimaryScreen(); CGFloat area = -1;
  for (NSScreen *screen in NSScreen.screens) {
    NSRect intersection = NSIntersectionRect(frame, screen.frame);
    CGFloat next = NSWidth(intersection) * NSHeight(intersection);
    if (next > area || (next == area && screen == SparkPrimaryScreen())) { best = screen; area = next; }
  }
  return best;
}
static inline NSDictionary *SparkBoundsForWindow(NSWindow *window) {
  NSScreen *screen = SparkOwningScreen(window.frame);
  return SparkLogicalBounds(window.frame, screen.frame, SparkScreenId(screen) ?: @"");
}
static inline NSString *SparkPersistentScreenId(NSScreen *screen) {
  CFUUIDRef uuid = CGDisplayCreateUUIDFromDisplayID([screen.deviceDescription[@"NSScreenNumber"] unsignedIntValue]);
  NSString *value = uuid ? CFBridgingRelease(CFUUIDCreateString(kCFAllocatorDefault, uuid)) : nil;
  if (uuid) CFRelease(uuid);
  return value;
}
// The pointer in Spark's coordinate vocabulary: the display containing the
// point, with display-relative logical units (top-left origin, Y downward).
static inline NSDictionary *SparkCursorPoint(void) {
  NSPoint point = NSEvent.mouseLocation;
  for (NSScreen *screen in NSScreen.screens) {
    NSRect frame = screen.frame;
    if (point.x >= NSMinX(frame) && point.x < NSMaxX(frame) && point.y >= NSMinY(frame) && point.y < NSMaxY(frame))
      return @{ @"displayId": SparkScreenId(screen) ?: @"", @"x": @(point.x - NSMinX(frame)), @"y": @(NSMaxY(frame) - point.y) };
  }
  NSScreen *primary = SparkPrimaryScreen();
  return @{ @"displayId": SparkScreenId(primary) ?: @"", @"x": @(point.x - NSMinX(primary.frame)), @"y": @(NSMaxY(primary.frame) - point.y) };
}
static inline NSDictionary *SparkDisplayInfoForScreen(NSScreen *screen) {
  NSMutableDictionary *workArea = [SparkLogicalBounds(screen.visibleFrame, screen.frame, SparkScreenId(screen)) mutableCopy];
  [workArea removeObjectForKey:@"displayId"];
  return @{ @"id": SparkScreenId(screen), @"persistentId": SparkPersistentScreenId(screen) ?: NSNull.null,
    @"name": screen.localizedName, @"primary": @(screen == SparkPrimaryScreen()),
    @"size": @{ @"width": @(NSWidth(screen.frame)), @"height": @(NSHeight(screen.frame)) }, @"workArea": workArea, @"scaleFactor": @(screen.backingScaleFactor) };
}
static inline NSArray<NSDictionary *> *SparkDisplayInfo(void) {
  NSMutableArray *result = [NSMutableArray new];
  for (NSScreen *screen in NSScreen.screens) [result addObject:SparkDisplayInfoForScreen(screen)];
  return result;
}
// Display details for @legendapp/spark/displays (docs/displays.md): the display info above plus arrangement
// origin, safe area, refresh rate, color space and EDR headroom.
static inline double SparkRounded(double value) { return round(value * 100) / 100; }
static inline NSDictionary *SparkDisplayDetailsForScreen(NSScreen *screen, NSRect primary) {
  NSMutableDictionary *details = [SparkDisplayInfoForScreen(screen) mutableCopy];
  NSRect frame = screen.frame;
  details[@"origin"] = @{ @"x": @(NSMinX(frame) - NSMinX(primary)), @"y": @(NSMaxY(primary) - NSMaxY(frame)) };
  NSEdgeInsets safe = screen.safeAreaInsets;
  details[@"safeArea"] = @{ @"top": @(safe.top), @"left": @(safe.left), @"bottom": @(safe.bottom), @"right": @(safe.right) };
  // ProMotion and adaptive-sync displays vary between the two intervals; fixed-rate displays report one.
  // A non-positive interval has no rate: null, which JavaScript rejects as E_INVALID_DATA (an infinite
  // number would make NSJSONSerialization raise).
  NSTimeInterval shortest = screen.minimumRefreshInterval, longest = screen.maximumRefreshInterval;
  if (shortest > 0 && longest > 0) {
    double maximum = SparkRounded(1 / shortest), minimum = SparkRounded(1 / longest);
    // AppKit updates these intervals a few hundred milliseconds after a mode change's notification, with no
    // further one; Core Graphics already has a fixed mode's rate then. It reports 0 when it has no rate.
    if (minimum == maximum) {
      CGDisplayModeRef mode = CGDisplayCopyDisplayMode([screen.deviceDescription[@"NSScreenNumber"] unsignedIntValue]);
      double rate = mode ? CGDisplayModeGetRefreshRate(mode) : 0;
      CGDisplayModeRelease(mode);
      if (rate > 0) minimum = maximum = SparkRounded(rate);
    }
    details[@"refreshRate"] = @{ @"maximum": @(maximum), @"minimum": @(minimum), @"variable": @(minimum < maximum) };
  } else details[@"refreshRate"] = NSNull.null;
  NSColorSpace *space = screen.colorSpace;
  NSString *name = space.localizedName ?: CFBridgingRelease(CGColorSpaceCopyName(space.CGColorSpace));
  details[@"colorSpace"] = @{ @"name": name ?: (id)NSNull.null, @"gamut": [screen canRepresentDisplayGamut:NSDisplayGamutP3] ? @"p3" : @"srgb" };
  CGFloat reference = screen.maximumReferenceExtendedDynamicRangeColorComponentValue;
  details[@"edrHeadroom"] = @{ @"current": @(SparkRounded(screen.maximumExtendedDynamicRangeColorComponentValue)),
    @"potential": @(SparkRounded(screen.maximumPotentialExtendedDynamicRangeColorComponentValue)), @"reference": reference > 0 ? @(SparkRounded(reference)) : NSNull.null };
  return details;
}
static inline NSArray<NSDictionary *> *SparkDisplayDetails(void) {
  NSRect primary = SparkPrimaryScreen().frame;
  NSMutableArray *result = [NSMutableArray new];
  for (NSScreen *screen in NSScreen.screens) [result addObject:SparkDisplayDetailsForScreen(screen, primary)];
  return result;
}
