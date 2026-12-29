#import <AppKit/AppKit.h>
#import <objc/runtime.h>
#include <cassert>
// Isolate AppKit's process-wide coalescing setting and record every forwarded wheel.
@interface Input : NSObject
@property NSEventPhase phase, momentumPhase;
@property CGFloat scrollingDeltaX, scrollingDeltaY;
@property BOOL hasPreciseScrollingDeltas;
@property NSTimeInterval timestamp;
@property NSWindow *window;
@property NSPoint locationInWindow;
+ (id)addLocalMonitorForEventsMatchingMask:(NSEventMask)mask handler:(Input *(^)(Input *))handler;
+ (BOOL)mouseCoalescingEnabled;
+ (void)setMouseCoalescingEnabled:(BOOL)value;
@end
static BOOL enabled = YES;
static Input *(^monitor)(Input *);
@implementation Input
+ (id)addLocalMonitorForEventsMatchingMask:(NSEventMask)mask handler:(Input *(^)(Input *))handler {
  monitor = handler;
  return handler;
}
+ (BOOL)mouseCoalescingEnabled { return enabled; }
+ (void)setMouseCoalescingEnabled:(BOOL)value { enabled = value; }
@end
@interface FakeWindow : NSObject
@property id contentView;
@property id enclosingScrollView;
@end
@implementation FakeWindow
- (id)superview { return nil; }
- (id)hitTest:(NSPoint)point { return self; }
- (BOOL)isKeyWindow { return YES; }
- (NSScreen *)screen { return nil; }
@end
@interface Base : NSObject
@property NSWindow *window;
@property NSView *documentView;
@property NSClipView *contentView;
@property NSMutableArray *seen;
@end
@implementation Base
+ (BOOL)isCompatibleWithResponsiveScrolling { return YES; }
- (void)scrollWheel:(Input *)event { [_seen addObject:event]; }
- (void)scrollClipView:(NSClipView *)clip toPoint:(NSPoint)point {}
- (void)viewWillMoveToWindow:(NSWindow *)window {}
@end
@interface RCTEnhancedScrollView : Base
@end
@interface CustomScrollView : RCTEnhancedScrollView
@end
@implementation CustomScrollView
@end
@protocol RCTUIScrollViewDelegate
@end
#define NSEvent Input
#include "Wheel.inc"
@end
#undef NSEvent
int main() {
 @autoreleasepool {
  RCTEnhancedScrollView *view = [RCTEnhancedScrollView new];
  FakeWindow *window = [FakeWindow new];
  window.contentView = window;
  view.window = (id)window;
  view.documentView = [[NSView alloc] initWithFrame:NSMakeRect(0,0,100,800)];
  view.contentView = (id)[[NSView alloc] initWithFrame:NSMakeRect(0,0,100,100)];
  view.seen = [NSMutableArray array];
  auto send = [&](NSEventPhase phase, CGFloat x = 0) {
    Input *event = [Input new];
    event.window = view.window;
    event.phase = phase;
    event.hasPreciseScrollingDeltas = YES;
    event.scrollingDeltaY = 5;
    event.scrollingDeltaX = x;
    if ([view sparkPaceWheel:event]) [view scrollWheel:event];
    return event;
  };
  auto wait = [](double seconds) { [NSRunLoop.mainRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:seconds]]; };
  NSObject *owner = [NSObject new];
  CustomScrollView *custom = [CustomScrollView new];
  [custom sparkSetListOwner:owner];
  assert(custom.class == CustomScrollView.class && !monitor);
  assert([RCTEnhancedScrollView isCompatibleWithResponsiveScrolling]);
  [view sparkSetListOwner:owner];
  assert(![view.class isCompatibleWithResponsiveScrolling] && monitor);
  Input *begin = [Input new];
  begin.window = view.window;
  begin.phase = NSEventPhaseBegan;
  begin.hasPreciseScrollingDeltas = YES;
  begin.scrollingDeltaY = 8;
  window.enclosingScrollView = [RCTEnhancedScrollView new];
  assert(monitor(begin) == begin && !sparkWheelOwner);
  window.enclosingScrollView = view;
  assert(monitor(begin) == begin && sparkWheelOwner == view && !enabled);
  [view sparkSetListOwner:nil];
  assert(view.class == RCTEnhancedScrollView.class && !sparkWheelOwner && enabled);
  assert(monitor(begin) == begin && !sparkWheelOwner);
  window.contentView = nil;
  window.enclosingScrollView = nil;
  // Horizontal gestures pass through.
  send(NSEventPhaseBegan, 12);
  assert(enabled && !sparkWheelOwner);
  [view.seen removeAllObjects];
  // Hold the second movement and end until the clip responds or times out.
  Input *a = send(NSEventPhaseBegan), *b = send(NSEventPhaseChanged), *c = send(NSEventPhaseEnded);
  assert(!enabled && view.seen.count == 1);
  assert([view sparkScrollWheelForClip] == a && ![view sparkQueuedScrollEnd]);
  [view scrollClipView:view.contentView toPoint:NSZeroPoint];
  wait(.06);
  assert((enabled && [view.seen isEqual:@[a,b,c]]));
  Input *last = send(NSEventPhaseBegan);
  Input *cancel = send(NSEventPhaseCancelled);
  assert([view sparkScrollWheelForClip] == last && [view sparkQueuedScrollEnd] == cancel);
  // A list can acknowledge the proposal while it waits for row coverage.
  [view sparkAcknowledgeScrollWheel];
  assert(![view sparkScrollWheelForClip] && [view sparkQueuedScrollEnd] == cancel);
  wait(.06);
  assert(enabled && ![view sparkQueuedScrollEnd] && view.seen.lastObject == cancel);
  [view.seen removeAllObjects];
  send(NSEventPhaseBegan);
  send(NSEventPhaseChanged);
  send(NSEventPhaseCancelled);
  wait(.08);
  assert(enabled && view.seen.count == 3);
  send(NSEventPhaseBegan);
  wait(.18);
  assert(enabled && !sparkWheelOwner);
  send(NSEventPhaseBegan);
  send(NSEventPhaseChanged);
  [NSNotificationCenter.defaultCenter postNotificationName:NSWindowDidResignKeyNotification object:view.window];
  assert(enabled && view.seen.count == 6);
  // Detaching must preserve an existing process policy.
  enabled = NO;
  send(NSEventPhaseBegan);
  send(NSEventPhaseChanged);
  [view viewWillMoveToWindow:nil];
  wait(.06);
  assert(!enabled && !sparkWheelOwner && view.seen.count == 8);
  puts("Wheel pacing passed");
 }
}
