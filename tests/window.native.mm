#import <AppKit/AppKit.h>
#import <objc/runtime.h>
#include <cassert>
#include <memory>
typedef void (^RCTPromiseResolveBlock)(id);
typedef void (^RCTPromiseRejectBlock)(NSString *, NSString *, NSError *);
#define RCT_EXPORT_MODULE(...)
namespace facebook::react {
struct TurboModule { virtual ~TurboModule() = default; };
struct ObjCTurboModule { struct InitParams {}; };
struct NativeDesktopWindowManagerSpecJSI : TurboModule { NativeDesktopWindowManagerSpecJSI(ObjCTurboModule::InitParams const &) {} };
}
@interface RNDesktopWindows : NSObject
- (void)call:(NSString *)method args:(NSString *)json resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject;
@end
@interface TestSurface : NSObject
- (void)stop;
@end
@implementation TestSurface
- (void)stop {}
@end
@interface RCTSurfaceHostingView : NSView
@property TestSurface *surface;
@end
@implementation RCTSurfaceHostingView @end
static NSMutableArray *events;
static void SparkEmit(NSDictionary *event) { [events addObject:event]; }
static NSString *SparkNamespace() { return @"window-tests"; }
static NSString *SparkJSON(id value) { return [[NSString alloc] initWithData:[NSJSONSerialization dataWithJSONObject:value options:NSJSONWritingFragmentsAllowed error:nil] encoding:NSUTF8StringEncoding]; }
static NSDictionary *SparkArgs(NSString *json) { return [NSJSONSerialization JSONObjectWithData:[json dataUsingEncoding:NSUTF8StringEncoding] options:0 error:nil]; }
static void SparkInvalid(RCTPromiseRejectBlock reject, NSString *message) { reject(@"E_INVALID_ARGUMENT", message, nil); }
// The harness strips imports, SparkTestDriver.h included; these apps are never driven.
static BOOL SparkTestDriverActive(void) { return NO; }
static BOOL SparkSafeMode(void) { return NO; }
typedef void (^SparkTestDriverReply)(NSDictionary *reply);
typedef void (^SparkTestDriverHandler)(NSDictionary *request, SparkTestDriverReply reply);
static NSMutableDictionary<NSString *, SparkTestDriverHandler> *driverCommands;
static void SparkTestDriverRegisterCommand(NSString *name, SparkTestDriverHandler handler) { if (!driverCommands) driverCommands = [NSMutableDictionary new]; driverCommands[name] = handler; }
// ACTUAL_IMPLEMENTATION
@interface TestWindow : NSObject
@property (weak) id<NSWindowDelegate> delegate;
@property NSView *contentView;
@property NSWindow *sheetParent;
@property NSWindow *parentWindow;
@property NSRect frame;
@property BOOL closed;
- (void)close;
@end
@implementation TestWindow
- (void)close { self.closed = YES; [self.delegate windowWillClose:[NSNotification notificationWithName:NSWindowWillCloseNotification object:self]]; }
@end
static void Pump() { for (int i=0; i<20; ++i) [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.001]]; }
static NSString *failure = nil, *reply = nil;
static void Call(RNDesktopWindows *api, NSString *method, NSDictionary *args) {
  failure = nil; reply = nil; [api call:method args:SparkJSON(args) resolve:^(id value) { reply = value; } reject:^(NSString *code, NSString *, NSError *) { failure = code; }]; Pump();
}
static NSDictionary *DriverCommand(NSString *name, NSDictionary *request) {
  __block NSDictionary *answer = nil; driverCommands[name](request, ^(NSDictionary *value) { answer = value; }); Pump(); return answer;
}
// Display observation through the module: observe returns a snapshot with the current sequence, the driver's
// simulated source reaches listeners as displaysChanged, and unobserve stops native observation.
static void TestDisplays(RNDesktopWindows *api) {
  Call(api, @"observeDisplays", @{}); assert(!failure);
  NSDictionary *snapshot = SparkArgs(reply); double sequence = [snapshot[@"sequence"] doubleValue];
  assert([snapshot[@"displays"] count] == NSScreen.screens.count);
  NSArray *simulated = @[@{ @"id": @"901", @"primary": @YES }];
  assert([DriverCommand(@"simulateDisplays", @{ @"displays": simulated })[@"ok"] boolValue]);
  NSDictionary *event = events.lastObject;
  assert([event[@"type"] isEqual:@"displayDetailsChanged"] && [event[@"displays"] isEqual:simulated] && [event[@"sequence"] doubleValue] > sequence);
  Call(api, @"displayDetails", @{}); assert([SparkArgs(reply) isEqual:simulated]);
  assert([DriverCommand(@"simulateDisplays", @{ @"displays": NSNull.null })[@"ok"] boolValue]);
  assert([events.lastObject[@"displays"] count] == NSScreen.screens.count);
  for (id invalid in @[@[], @"901", @[@1]]) assert([DriverCommand(@"simulateDisplays", @{ @"displays": invalid })[@"error"][@"code"] isEqual:@"E_INVALID_ARGUMENT"]);
  assert([DriverCommand(@"simulateDisplays", @{})[@"error"][@"code"] isEqual:@"E_INVALID_ARGUMENT"]);
  Call(api, @"unobserveDisplays", @{}); assert(!failure);
  NSUInteger count = events.count;
  DriverCommand(@"simulateDisplays", @{ @"displays": simulated }); DriverCommand(@"simulateDisplays", @{ @"displays": NSNull.null });
  assert(events.count == count);
  puts("Display observation passed");
}
int main() { @autoreleasepool {
  events = [NSMutableArray new]; windows = LegendWindowRegistry.sharedRegistry.windows;
  TestWindow *window = [TestWindow new]; windows[@"editor"] = (NSWindow *)window;
  RNDesktopWindows *api = [RNDesktopWindows new];
  __block NSString *result = nil, *failure = nil;
  auto call = ^(NSString *method, NSDictionary *args) {
    [api call:method args:SparkJSON(args) resolve:^(id value) { result = value; } reject:^(NSString *code, NSString *, NSError *) { failure = code; }]; Pump();
  };
  call(@"closeGuard", @{ @"id": @"editor", @"enabled": @YES, @"guardId": @"guard" }); assert(!failure);
  NSString *instance = delegates[@"editor"].instanceId;
  result = nil; call(@"close", @{ @"id": @"editor" }); assert(!result && !window.closed);
  NSDictionary *request = events.lastObject; assert([request[@"type"] isEqual:@"beforeClose"]); assert([request[@"instanceId"] isEqual:instance]);
  // Re-arming the same dispatcher acknowledges teardown without allowing a native close.
  call(@"closeGuard", @{ @"id": @"editor", @"instanceId": instance, @"enabled": @YES, @"guardId": @"guard" });
  assert(!failure && delegates[@"editor"].guarded && !delegates[@"editor"].pending && !window.closed);
  call(@"replyClose", @{ @"id": @"editor", @"instanceId": instance, @"guardId": @"guard", @"requestId": request[@"requestId"], @"allow": @YES });
  assert(!window.closed);
  result = nil; call(@"close", @{ @"id": @"editor" }); assert(!result && !window.closed);
  request = events.lastObject;
  call(@"replyClose", @{ @"id": @"editor", @"instanceId": instance, @"guardId": @"guard", @"requestId": request[@"requestId"], @"allow": @NO });
  assert(!window.closed); assert(delegates[@"editor"].closeWaiters.count == 0);
  __block NSString *closedResult = nil;
  [api call:@"close" args:SparkJSON(@{ @"id": @"editor" }) resolve:^(id value) { closedResult = value; } reject:^(NSString *, NSString *, NSError *) { assert(false); }]; Pump();
  request = events.lastObject;
  call(@"replyClose", @{ @"id": @"editor", @"instanceId": instance, @"guardId": @"guard", @"requestId": request[@"requestId"], @"allow": @YES });
  assert(window.closed); assert([closedResult isEqual:@"{\"closed\":true}"]); assert(!windows[@"editor"]);
  TestWindow *replacement = [TestWindow new]; windows[@"editor"] = (NSWindow *)replacement;
  failure = nil; call(@"closeGuard", @{ @"id": @"editor", @"instanceId": instance, @"guardId": @"guard", @"enabled": @NO });
  assert([failure isEqual:@"E_NOT_FOUND"]); assert(![delegates[@"editor"].instanceId isEqual:instance]);
  puts("Window guards passed");
  TestDisplays(api);
} }
