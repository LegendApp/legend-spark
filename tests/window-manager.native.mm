#import <AppKit/AppKit.h>
#import <CoreImage/CoreImage.h>
#import <CoreGraphics/CoreGraphics.h>
#import <objc/runtime.h>
#import <QuartzCore/QuartzCore.h>
#include <memory>
#include <cmath>
#include <cassert>
#define RCT_EXPORT_MODULE(...)
static void RCTExecuteOnMainQueue(dispatch_block_t block) { block(); }
@interface RCTUIView : NSView
@property NSColor *backgroundColor;
@end
@implementation RCTUIView @end
typedef void (^RCTPromiseResolveBlock)(id);
typedef void (^RCTPromiseRejectBlock)(NSString *, NSString *, NSError *);
namespace facebook::react {
struct TurboModule { virtual ~TurboModule() = default; };
struct ObjCTurboModule { struct InitParams {}; };
struct NativeDesktopWindowManagerSpecJSI : TurboModule { NativeDesktopWindowManagerSpecJSI(ObjCTurboModule::InitParams const &) {} };
struct NativeWindowManagerSpecJSI : TurboModule { NativeWindowManagerSpecJSI(ObjCTurboModule::InitParams const &) {} };
namespace ReactMarker { struct StartupLogger {
 static StartupLogger& getInstance() { static StartupLogger value; return value; }
 double getAppStartupStartTime() { return NAN; }
 double getInitReactRuntimeStartTime() { return NAN; }
 double getRunJSBundleStartTime() { return NAN; }
 double getRunJSBundleEndTime() { return NAN; }
 double getInitReactRuntimeEndTime() { return NAN; }
 double getAppStartupEndTime() { return NAN; }
}; }
}
@interface RCTBridge : NSObject @end
@implementation RCTBridge @end
@interface RCTEventEmitter : NSObject
@property RCTBridge *bridge;
- (void)sendEventWithName:(NSString *)name body:(id)body;
- (void)invalidate;
@end
@implementation RCTEventEmitter
- (void)sendEventWithName:(NSString *)name body:(id)body {}
- (void)invalidate {}
@end
@interface RCTRootViewFactory : NSObject
- (NSView *)viewWithModuleName:(NSString *)name initialProperties:(NSDictionary *)props;
@end
@implementation RCTRootViewFactory
- (NSView *)viewWithModuleName:(NSString *)name initialProperties:(NSDictionary *)props { return nil; }
@end
@interface RCTRootView : RCTUIView
- (instancetype)initWithBridge:(RCTBridge *)bridge moduleName:(NSString *)name initialProperties:(NSDictionary *)props;
@end
@implementation RCTRootView
- (instancetype)initWithBridge:(RCTBridge *)bridge moduleName:(NSString *)name initialProperties:(NSDictionary *)props { return [super init]; }
@end
@interface RNWindowManager : RCTEventEmitter
+ (NSWindow *)getMainWindow;
@end
static NSMutableArray *events;
NSString *const SparkDesktopEvent = @"desktop";
void SparkEmit(NSDictionary *event) { [events addObject:event]; }
NSDictionary *SparkStartupTiming() { return @{}; }
NSDictionary *SparkLifecycleConfiguration() { return @{}; }
@interface RCTSurface : NSObject
- (void)stop;
@end
@implementation RCTSurface
- (void)stop {}
@end
@interface RCTSurfaceHostingView : NSView
@property RCTSurface *surface;
@end
@implementation RCTSurfaceHostingView @end
@interface RNDesktopWindows : RCTEventEmitter @end
static BOOL testSafeMode, testDriverMode;
static BOOL SparkSafeMode(void) { return testSafeMode; }
static BOOL SparkTestDriverActive(void) { return testDriverMode; }
NSString *SparkNamespace(void) { return @"spark-window-manager-test"; }
NSDictionary *SparkArgs(NSString *json) { return [NSJSONSerialization JSONObjectWithData:[json dataUsingEncoding:NSUTF8StringEncoding] options:0 error:nil]; }
NSString *SparkJSON(id value) { return [[NSString alloc] initWithData:[NSJSONSerialization dataWithJSONObject:value options:0 error:nil] encoding:NSUTF8StringEncoding]; }
void SparkInvalid(RCTPromiseRejectBlock reject, NSString *message) { reject(@"E_INVALID_ARGUMENT", message, nil); }
@interface TestDefaults : NSObject
@property NSMutableDictionary *values;
@property NSUInteger reads;
@end
@implementation TestDefaults
- (instancetype)init { if ((self = [super init])) self.values = [NSMutableDictionary new]; return self; }
- (id)arrayForKey:(NSString *)key { self.reads++; return self.values[key]; }
- (id)dictionaryForKey:(NSString *)key { self.reads++; return self.values[key]; }
- (id)stringForKey:(NSString *)key { return self.values[key]; }
- (void)setObject:(id)value forKey:(NSString *)key { self.values[key] = value; }
- (void)removeObjectForKey:(NSString *)key { [self.values removeObjectForKey:key]; }
@end
static TestDefaults *testDefaults;
@interface MainWindowOwner : NSObject <NSApplicationDelegate>
@property NSWindow *window;
@end
@implementation MainWindowOwner @end
// ACTUAL_IMPLEMENTATION
static NSMutableArray<NSDictionary *> *startupShells;
extern "C" void LegendPrepareSidebarSplitViewStartup(NSWindow *, NSDictionary *configuration) { if (configuration) [startupShells addObject:configuration]; }
extern "C" BOOL LegendAttachSidebarSplitViewStartupRoot(NSWindow *, NSView *, void (^)(void)) { return NO; }
extern "C" void LegendFinishSidebarSplitViewStartup(NSWindow *) {}
// A collapsed search item takes focus once NSToolbar has laid out its expanded field.
static void WaitForEditor(NSSearchField *searchField) {
  NSDate *deadline = [NSDate dateWithTimeIntervalSinceNow:2];
  while (!searchField.currentEditor && deadline.timeIntervalSinceNow > 0) [NSRunLoop.mainRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.01]];
}
static void CallWindow(RNDesktopWindows *module, NSString *method, NSDictionary *args) {
  __block BOOL done = NO;
  [module call:method args:SparkJSON(args) resolve:^(id) { done = YES; } reject:^(NSString *, NSString *, NSError *) { assert(false); }];
  NSDate *deadline = [NSDate dateWithTimeIntervalSinceNow:2];
  while (!done && deadline.timeIntervalSinceNow > 0) [NSRunLoop.mainRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.01]];
  assert(done);
}
int main() { @autoreleasepool {
  testDefaults = [TestDefaults new];
  events = [NSMutableArray new];
  RNWindowManager *manager = [RNWindowManager new];
  NSSlider *slider = [NSSlider sliderWithValue:0.375 minValue:0 maxValue:1 target:nil action:nil];
  objc_setAssociatedObject(slider, &LegendToolbarControlMetadataKey, @{ @"windowIdentifier": @"editor", @"instanceId": @"instance", @"itemId": @"menu", @"value": @"volume" }, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
  [manager toolbarMenuSliderChanged:slider];
  NSDictionary *event = events.lastObject;
  assert([event[@"type"] isEqual:@"toolbarMenuAction"]);
  assert([event[@"instanceId"] isEqual:@"instance"]);
  assert([event[@"action"][@"type"] isEqual:@"valueChanged"]);
  assert([event[@"action"][@"itemId"] isEqual:@"volume"]);
  assert([event[@"action"][@"value"] doubleValue] == 0.375);
  NSSegmentedControl *segment = [[NSSegmentedControl alloc] initWithFrame:NSZeroRect]; segment.segmentCount = 1; segment.selectedSegment = 0;
  objc_setAssociatedObject(segment, &LegendToolbarControlMetadataKey, @{ @"windowIdentifier": @"editor", @"instanceId": @"instance", @"itemId": @"segment", @"values": @[@""] }, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
  [manager toolbarSegmentedControlChanged:segment];
  assert([events.lastObject[@"type"] isEqual:@"toolbarSelectionChanged"]);
  assert([events.lastObject[@"value"] isEqual:@""]);
  __block NSString *error = nil;
  [manager setWindowOptions:@"missing" optionsJson:@"{}" resolve:^(id) { assert(false); } reject:^(NSString *code, NSString *, NSError *) { error = code; }];
  assert([error isEqual:@"E_NOT_FOUND"]); assert(!manager.windowOptions[@"missing"]);
  // An item shows text only when it declares a label; the fallback name never becomes its title.
  NSToolbar *toolbar = [[NSToolbar alloc] initWithIdentifier:@"LegendToolbarTest"];
  manager.toolbarItemConfigs[toolbar.identifier] = @[
    @{ @"id": @"icon-only", @"type": @"menuButton", @"systemImageName": @"square.and.pencil", @"menuItems": @[] },
    @{ @"id": @"labelled", @"type": @"menuButton", @"label": @"Elapsed", @"systemImageName": @"sun.max", @"menuItems": @[] },
    @{ @"id": @"text-only", @"type": @"menuButton", @"label": @"Start", @"menuItems": @[] },
    @{ @"id": @"empty-label", @"type": @"menuButton", @"label": @"", @"menuItems": @[] },
    @{ @"id": @"mode-leading", @"type": @"segmented", @"placement": @"leading", @"segments": @[@{ @"label": @"A", @"value": @"a" }] },
    @{ @"id": @"mode-trailing", @"type": @"segmented", @"segments": @[@{ @"label": @"A", @"value": @"a" }] },
  ];
  // Segmented items follow placement like buttons: leading ones are navigational (beside the title).
  assert([manager toolbar:toolbar itemForItemIdentifier:@"legend.toolbar.mode-leading" willBeInsertedIntoToolbar:YES].navigational);
  assert(![manager toolbar:toolbar itemForItemIdentifier:@"legend.toolbar.mode-trailing" willBeInsertedIntoToolbar:YES].navigational);
  NSToolbarItem *iconOnly = [manager toolbar:toolbar itemForItemIdentifier:@"legend.toolbar.icon-only" willBeInsertedIntoToolbar:YES];
  assert([iconOnly.view isKindOfClass:NSButton.class]);
  assert([(NSButton *)iconOnly.view title].length == 0);
  assert([(NSButton *)iconOnly.view image] != nil);
  assert([(NSButton *)iconOnly.view imagePosition] == NSImageOnly);
  assert([iconOnly.label isEqual:@"icon-only"]);
  NSToolbarItem *labelled = [manager toolbar:toolbar itemForItemIdentifier:@"legend.toolbar.labelled" willBeInsertedIntoToolbar:YES];
  assert([(NSButton *)labelled.view title].length > 0);
  assert([(NSButton *)labelled.view imagePosition] == NSImageLeft);
  NSToolbarItem *textOnly = [manager toolbar:toolbar itemForItemIdentifier:@"legend.toolbar.text-only" willBeInsertedIntoToolbar:YES];
  assert([[[(NSButton *)textOnly.view title] copy] isEqual:@"Start"]);
  NSToolbarItem *emptyLabel = [manager toolbar:toolbar itemForItemIdentifier:@"legend.toolbar.empty-label" willBeInsertedIntoToolbar:YES];
  assert([(NSButton *)emptyLabel.view title].length == 0);
  assert([(NSButton *)emptyLabel.view frame].size.width <= LegendToolbarIconControlWidth);
  [NSApplication sharedApplication];
  NSWindow *window = [[NSWindow alloc] initWithContentRect:NSMakeRect(0, 0, 1280, 820)
    styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskResizable backing:NSBackingStoreBuffered defer:NO];
  window.releasedWhenClosed = NO;
  MainWindowOwner *owner = [MainWindowOwner new]; owner.window = window; NSApp.delegate = owner;
  for (NSDictionary *style in @[
    @{ @"titlebarControls": @[@{ @"systemImageName": @"spark.missing.symbol" }] },
    @{ @"toolbarItems": @[@{ @"systemImageName": @"spark.missing.symbol" }] },
    @{ @"toolbarItems": @[@{ @"segments": @[@{ @"systemImageName": @"spark.missing.symbol" }] }] },
    @{ @"toolbarItems": @[@{ @"menuItems": @[@{ @"systemImageName": @"spark.missing.symbol" }] }] }
  ]) {
    NSString *options = SparkJSON(@{ @"windowStyle": style });
    for (NSInteger operation = 0; operation < 3; operation++) {
      error = nil;
      RCTPromiseResolveBlock resolved = ^(id) { assert(false); };
      RCTPromiseRejectBlock rejected = ^(NSString *code, NSString *message, NSError *) { error = code; assert([message containsString:@"spark.missing.symbol"]); };
      if (operation == 0) [manager openWindow:options resolve:resolved reject:rejected];
      else if (operation == 1) [manager setMainWindowOptions:options resolve:resolved reject:rejected];
      else [manager setWindowOptions:@"main" optionsJson:options resolve:resolved reject:rejected];
      assert([error isEqual:@"E_INVALID_ARGUMENT"]);
      assert(window.toolbar == nil);
    }
  }
  // The host owns "main": it reaches the registry only after a window module call, so early calls must not depend on it.
  assert(manager.windows[@"main"] == nil);
  [manager setWindowOptions:@"main" optionsJson:SparkJSON(@{ @"title": @"Early" }) resolve:^(id) {} reject:^(NSString *, NSString *, NSError *) { assert(false); }];
  assert([window.title isEqual:@"Early"]);
  [manager setWindowToolbarItemText:@"main" itemId:@"missing" text:@"" resolve:^(id result) { assert(![result containsString:@"Window not found"]); } reject:^(NSString *, NSString *, NSError *) { assert(false); }];
  window.identifier = @"spark.main";
  [manager setWindowOptions:@"main" optionsJson:SparkJSON(@{ @"windowStyle": @{ @"toolbarItems": @[
    @{ @"id": @"early-button", @"type": @"button", @"label": @"Click" },
    @{ @"id": @"early-search", @"type": @"search", @"collapses": @YES }
  ] } }) resolve:^(id) {} reject:^(NSString *, NSString *, NSError *) { assert(false); }];
  [manager setMainWindowOptions:SparkJSON(@{ @"windowStyle": @{ @"titlebarControls": @[
    @{ @"id": @"early-titlebar", @"type": @"button", @"label": @"Click" }
  ] } }) resolve:^(id) {} reject:^(NSString *, NSString *, NSError *) { assert(false); }];
  NSToolbarItem *earlyButton = nil, *earlySearch = nil;
  for (NSToolbarItem *item in window.toolbar.items) {
    if ([item.itemIdentifier isEqual:@"legend.toolbar.early-button"]) earlyButton = item;
    if ([item.itemIdentifier isEqual:@"legend.toolbar.early-search"]) earlySearch = item;
  }
  assert(earlyButton && earlySearch);
  [manager focusToolbarSearchItem:@"main" itemId:@"early-search" value:@"early query" resolve:^(id) {} reject:^(NSString *, NSString *, NSError *) { assert(false); }];
  NSSearchField *earlyField = ((NSSearchToolbarItem *)earlySearch).searchField;
  WaitForEditor(earlyField);
  BOOL earlyFocused = earlyField.currentEditor != nil && window.firstResponder == earlyField.currentEditor;
  assert([earlyField.stringValue isEqual:@"early query"]);
  assert(manager.windows[@"main"] == nil);
  __block NSDictionary *observed;
  [[RNDesktopWindows new] call:@"observe" args:SparkJSON(@{ @"id": @"main" }) resolve:^(id result) { observed = SparkArgs(result); } reject:^(NSString *, NSString *, NSError *) { assert(false); }];
  NSDate *observeDeadline = [NSDate dateWithTimeIntervalSinceNow:2];
  while (!observed && observeDeadline.timeIntervalSinceNow > 0) [NSRunLoop.mainRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.01]];
  assert([observed[@"instanceId"] length] > 0);
  [events removeAllObjects];
  assert([NSApp sendAction:earlyButton.action to:earlyButton.target from:earlyButton]);
  NSSegmentedControl *earlyTitlebar = (NSSegmentedControl *)manager.titlebarAccessoryControllers[@"main"].firstObject.view;
  [earlyTitlebar performClick:nil];
  puts([SparkJSON(@{ @"earlyChrome": @{ @"focused": @(earlyFocused), @"observed": observed, @"events": [events copy] } }) UTF8String]);
  [manager setMainWindowOptions:SparkJSON(@{ @"windowStyle": @{ @"toolbarItems": @[], @"titlebarControls": @[] } }) resolve:^(id) {} reject:^(NSString *, NSString *, NSError *) { assert(false); }];
  NSDictionary *split = @{ @"restoreOnLaunch": @YES, @"sidebar": @{ @"width": @240 } };
  for (NSString *mode in @[@"safe", @"driver"]) {
    testSafeMode = [mode isEqual:@"safe"]; testDriverMode = !testSafeMode;
    NSArray *saved = @[SparkJSON(@{ @"identifier": @"persisted", @"title": @"Saved title", @"restoreOnLaunch": @YES })];
    testDefaults.values[LegendRestorableWindowOptionsDefaultsKey] = saved;
    testDefaults.values[LegendMainWindowStartupSplitViewKey] = split;
    NSUInteger reads = testDefaults.reads;
    assert(LegendReadRestorableWindowOptions().count == 0);
    assert(LegendMainWindowStartupSplitViewConfiguration() == nil);
    [manager recordWindowOptions:@{ @"restoreOnLaunch": @YES, @"width": @600 } identifier:@"persisted" moduleName:@"test"];
    assert(manager.windowOptions[@"persisted"][@"title"] == nil);
    [manager recordWindowOptions:@{ @"height": @400 } identifier:@"persisted" moduleName:@"test"];
    assert([manager.windowOptions[@"persisted"][@"width"] isEqual:@600]);
    [manager handleWindowClosedForIdentifier:@"persisted" closeWindow:NO];
    assert(manager.windowOptions[@"persisted"] == nil);
    assert([testDefaults.values[LegendRestorableWindowOptionsDefaultsKey] isEqual:saved]);
    for (id layout in @[@{ @"restoreOnLaunch": @YES, @"sidebar": @{ @"width": @300 } }, NSNull.null]) {
      [manager setMainWindowOptions:SparkJSON(@{ @"windowStyle": @{ @"startupSplitView": layout } }) resolve:^(id) {} reject:^(NSString *, NSString *, NSError *) { assert(false); }];
      assert([testDefaults.values[LegendMainWindowStartupSplitViewKey] isEqual:split]);
    }
    [manager hideMainWindow:^(id) {} reject:^(NSString *, NSString *, NSError *) { assert(false); }];
    assert([testDefaults.values[LegendMainWindowStartupSplitViewKey] isEqual:split]);
    assert(testDefaults.reads == reads);
  }
  testSafeMode = testDriverMode = NO;
  assert([LegendMainWindowStartupSplitViewConfiguration() isEqual:split]);
  [manager recordWindowOptions:@{ @"width": @610 } identifier:@"persisted" moduleName:@"test"];
  assert([manager.windowOptions[@"persisted"][@"title"] isEqual:@"Saved title"]);
  assert([LegendFindRestorableWindowOptions(@"persisted")[@"width"] isEqual:@610]);
  [manager handleWindowClosedForIdentifier:@"persisted" closeWindow:NO];
  assert(LegendReadRestorableWindowOptions().count == 0);
  [manager hideMainWindow:^(id) {} reject:^(NSString *, NSString *, NSError *) { assert(false); }];
  assert(testDefaults.values[LegendMainWindowStartupSplitViewKey] == nil);
  [manager setMainWindowOptions:SparkJSON(@{ @"windowStyle": @{ @"startupSplitView": split } }) resolve:^(id) {} reject:^(NSString *, NSString *, NSError *) { assert(false); }];
  assert([testDefaults.values[LegendMainWindowStartupSplitViewKey] isEqual:split]);
  [manager setMainWindowOptions:SparkJSON(@{ @"windowStyle": @{ @"startupSplitView": NSNull.null } }) resolve:^(id) {} reject:^(NSString *, NSString *, NSError *) { assert(false); }];
  assert(testDefaults.values[LegendMainWindowStartupSplitViewKey] == nil);
  RNDesktopWindows *module = [RNDesktopWindows new];
  NSString *boundsKey = [SparkNamespace() stringByAppendingString:@".bounds.bounds-probe"];
  NSDictionary *savedBounds = @{ @"version": @1, @"bounds": @{ @"x": @100, @"y": @100, @"width": @500, @"height": @350 } };
  for (NSString *mode in @[@"safe", @"driver", @"normal"]) {
    testSafeMode = [mode isEqual:@"safe"]; testDriverMode = [mode isEqual:@"driver"];
    NSWindow *probe = [[NSWindow alloc] initWithContentRect:NSMakeRect(0, 0, 200, 200) styleMask:NSWindowStyleMaskTitled backing:NSBackingStoreBuffered defer:NO];
    probe.releasedWhenClosed = NO;
    LegendWindowRegistry.sharedRegistry.windows[@"bounds-probe"] = probe;
    testDefaults.values[boundsKey] = savedBounds;
    NSUInteger reads = testDefaults.reads;
    CallWindow(module, @"completeOpen", @{ @"id": @"bounds-probe", @"restoreBounds": @YES, @"show": @NO });
    BOOL restoring = [mode isEqual:@"normal"];
    assert(probe.frame.size.width == (restoring ? 500 : 640));
    assert(probe.frame.size.height == (restoring ? 350 : 480));
    assert(delegates[@"bounds-probe"].restoreBounds == restoring);
    [probe setFrame:NSMakeRect(10, 10, 700, 500) display:NO]; Event(@"resize", @"bounds-probe");
    if (restoring) assert([testDefaults.values[boundsKey][@"bounds"][@"width"] isEqual:@700]);
    else { assert([testDefaults.values[boundsKey] isEqual:savedBounds]); assert(testDefaults.reads == reads); }
    [probe close];
  }
  testSafeMode = testDriverMode = NO;
  // A default size applies to new windows, while a precreated shell already has its launch frame.
  NSWindow *editor = [[NSWindow alloc] initWithContentRect:NSMakeRect(0, 0, 200, 200) styleMask:NSWindowStyleMaskTitled backing:NSBackingStoreBuffered defer:NO];
  editor.releasedWhenClosed = NO;
  LegendWindowRegistry.sharedRegistry.windows[@"editor-frame"] = editor;
  NSMutableDictionary *open = [@{ @"id": @"editor-frame", @"size": @{ @"width": @600, @"height": @400 }, @"show": @NO } mutableCopy];
  CallWindow(module, @"completeOpen", open);
  assert(NSEqualSizes(editor.frame.size, NSMakeSize(600, 400)));
  [editor setFrame:NSMakeRect(100, 100, 500, 350) display:NO];
  objc_setAssociatedObject(editor, NSSelectorFromString(@"sparkRestoredShell"), @YES, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
  CallWindow(module, @"completeOpen", open);
  assert(NSEqualSizes(editor.frame.size, NSMakeSize(500, 350)));
  open[@"position"] = @{ @"displayId": SparkScreenId(SparkPrimaryScreen()), @"x": @60, @"y": @80 };
  CallWindow(module, @"completeOpen", open);
  assert(NSEqualSizes(editor.frame.size, NSMakeSize(600, 400)));
  // A window can open right behind another one, and never takes the focus then.
  NSWindow *front = [[NSWindow alloc] initWithContentRect:NSMakeRect(0, 0, 200, 200) styleMask:NSWindowStyleMaskTitled backing:NSBackingStoreBuffered defer:NO];
  front.releasedWhenClosed = NO;
  LegendWindowRegistry.sharedRegistry.windows[@"front"] = front;
  [front orderFront:nil];
  open[@"show"] = @YES; open[@"showBehind"] = @"front";
  CallWindow(module, @"completeOpen", open);
  NSArray<NSNumber *> *numbers = [NSWindow windowNumbersWithOptions:0];
  assert(editor.visible && [numbers indexOfObject:@(front.windowNumber)] < [numbers indexOfObject:@(editor.windowNumber)]);
  [editor orderOut:nil]; [front orderOut:nil];
  CallWindow(module, @"completeOpen", open);
  assert(editor.visible && !editor.keyWindow);
  [front close]; [editor close];

  // A saved window waits, hidden and with its split view, until the app says which one is in front.
  startupShells = [NSMutableArray new];
  NSDictionary *shell = @{ @"sidebarWidth": @240, @"sidebarCollapsed": @NO, @"waitsForReady": @YES };
  NSMutableDictionary *waiting = [@{ @"identifier": @"waiting", @"restoreOnLaunch": @YES, @"windowStyle": @{ @"startupSplitView": shell } } mutableCopy];
  testDefaults.values[LegendRestorableWindowOptionsDefaultsKey] = @[SparkJSON(waiting)];
  NSWindow *saved = [[NSWindow alloc] initWithContentRect:NSMakeRect(0, 0, 200, 200) styleMask:NSWindowStyleMaskTitled backing:NSBackingStoreBuffered defer:NO];
  saved.releasedWhenClosed = NO;
  LegendPrecreatedWindows = LegendPrecreatedWindows ?: [NSMutableDictionary new];
  assert(!LegendPreparePrecreatedSplitWindow(@"waiting", YES));
  LegendPrecreatedWindows[@"waiting"] = saved;
  dispatch_block_t show = LegendPreparePrecreatedSplitWindow(@"waiting", YES);
  assert(show && !saved.visible && [startupShells.lastObject[@"sidebarCollapsed"] isEqual:@YES]);
  show();
  assert(saved.visible && !LegendPreparePrecreatedSplitWindow(@"waiting", YES));
  [saved orderOut:nil];
  LegendPrecreatedWindows[@"waiting"] = nil;
  show();
  assert(!saved.visible);
  [saved close];
  [testDefaults.values removeObjectForKey:LegendRestorableWindowOptionsDefaultsKey];
  RCTUIView *rootView = [[RCTUIView alloc] initWithFrame:window.contentView.bounds];
  window.contentView = rootView;
  LegendApplyWindowOptions(window, @{ @"windowStyle": @{ @"contentLayoutMode": @"fullSize" } });
  assert((window.styleMask & NSWindowStyleMaskFullSizeContentView) != 0);
  assert(window.contentView != rootView);
  assert(NSEqualRects(rootView.frame, window.contentView.bounds));
  LegendApplyWindowOptions(window, @{ @"windowStyle": @{ @"appearance": @"dark", @"backgroundColor": @"#191A1B", @"titlebarAppearsTransparent": @YES } });
  assert(LegendWindowUsesDarkAppearance(window));
  LegendApplyWindowOptions(window, @{ @"windowStyle": @{ @"appearance": @"light", @"backgroundColor": @"#f5f6f8", @"contentLayoutMode": @"contentLayoutGuide", @"titlebarAppearsTransparent": @YES } });
  assert(!LegendWindowUsesDarkAppearance(window));
  assert((window.styleMask & NSWindowStyleMaskFullSizeContentView) == 0);
  assert((window.styleMask & NSWindowStyleMaskTitled) != 0);
  assert((window.styleMask & NSWindowStyleMaskResizable) != 0);
  NSColor *lightBackground = LegendColorFromHexString(@"#f5f6f8");
  assert([window.backgroundColor isEqual:lightBackground]);
  assert(CGColorEqualToColor(window.contentView.layer.backgroundColor, lightBackground.CGColor));
  LegendApplyWindowOptions(window, @{ @"windowStyle": @{ @"contentLayoutMode": @"fullSize" } });
  assert((window.styleMask & NSWindowStyleMaskFullSizeContentView) != 0);
  assert(NSEqualRects(rootView.frame, window.contentView.bounds));
  LegendApplyWindowOptions(window, @{ @"windowStyle": @{ @"appearance": @"system" } });
  assert(window.appearance == nil);
  manager.windows[@"brightness-probe"] = window;
  NSDictionary *(^options)(double, NSString *) = ^NSDictionary *(double value, NSString *elapsed) {
    return @{ @"windowStyle": @{ @"toolbarItems": @[
      @{ @"id": @"appearance", @"type": @"menuButton", @"width": @36,
         @"menuItems": @[@{ @"id": @"brightness", @"title": @"Brightness", @"slider": @{ @"min": @0, @"max": @100, @"value": @(value) } }] },
      @{ @"id": @"start", @"type": @"button", @"label": @"Start" },
      @{ @"id": @"elapsed", @"type": @"menuButton", @"label": elapsed, @"width": @76, @"menuItems": @[] }
    ] } };
  };
  [manager applyToolbarItemsFromOptions:options(17, @"0:00") toWindow:window identifier:@"brightness-probe"];
  NSArray *originalItems = [window.toolbar.items copy];
  NSToolbarItem *appearance = nil;
  for (NSToolbarItem *item in originalItems) if ([item.itemIdentifier isEqual:@"legend.toolbar.appearance"]) appearance = item;
  assert(appearance != nil);
  NSView *anchor = appearance.view;
  NSRect originalFrame = window.frame;
  for (NSNumber *value in @[@80, @40, @0, @100, @17]) {
    NSString *elapsed = [NSString stringWithFormat:@"0:%02ld", value.longValue];
    [manager setWindowToolbarItemText:@"brightness-probe" itemId:@"elapsed" text:elapsed resolve:^(id result) { assert([result containsString:@"true"]); } reject:^(NSString *, NSString *, NSError *) { assert(false); }];
    [manager applyToolbarItemsFromOptions:options(value.doubleValue, elapsed) toWindow:window identifier:@"brightness-probe"];
    assert([window.toolbar.items isEqualToArray:originalItems]);
    assert(appearance.view == anchor);
    assert(NSEqualRects(window.frame, originalFrame));
    NSDictionary *metadata = objc_getAssociatedObject(anchor, &LegendToolbarControlMetadataKey);
    assert([metadata[@"menuItems"][0][@"slider"][@"value"] doubleValue] == value.doubleValue);
  }
  NSMutableDictionary *changed = [options(17, @"0:17") mutableCopy];
  NSMutableDictionary *style = [changed[@"windowStyle"] mutableCopy];
  NSMutableArray *changedItems = [style[@"toolbarItems"] mutableCopy];
  NSMutableDictionary *start = [changedItems[1] mutableCopy];
  start[@"label"] = @"Stop"; changedItems[1] = start;
  style[@"toolbarItems"] = changedItems; changed[@"windowStyle"] = style;
  [manager applyToolbarItemsFromOptions:changed toWindow:window identifier:@"brightness-probe"];
  assert(![window.toolbar.items isEqualToArray:originalItems]);
  NSDictionary *(^searchOptions)(NSArray *) = ^NSDictionary *(NSArray *trailing) {
    return @{ @"windowStyle": @{ @"toolbarItems": [@[@{ @"id": @"search", @"type": @"search", @"placement": @"leading" }] arrayByAddingObjectsFromArray:trailing] } };
  };
  NSToolbarItem *(^toolbarItem)(NSString *) = ^NSToolbarItem *(NSString *itemId) {
    for (NSToolbarItem *item in window.toolbar.items) if ([item.itemIdentifier isEqual:[@"legend.toolbar." stringByAppendingString:itemId]]) return item;
    return nil;
  };
  [manager applyToolbarItemsFromOptions:searchOptions(@[@{ @"id": @"go", @"type": @"button", @"label": @"Go", @"enabled": @YES }]) toWindow:window identifier:@"brightness-probe"];
  NSToolbarItem *search = toolbarItem(@"search");
  NSSearchField *searchField = [search isKindOfClass:NSSearchToolbarItem.class] ? ((NSSearchToolbarItem *)search).searchField : (NSSearchField *)search.view;
  searchField.stringValue = @"typed";
  // Unchanged items keep their control, so a search field keeps what the user typed when another item changes.
  for (NSArray *trailing in @[
    @[@{ @"id": @"go", @"type": @"button", @"label": @"Go", @"enabled": @NO }],
    @[@{ @"id": @"go", @"type": @"button", @"label": @"Go", @"enabled": @NO }, @{ @"id": @"more", @"type": @"button", @"label": @"More" }],
    @[@{ @"id": @"more", @"type": @"button", @"label": @"More" }, @{ @"id": @"go", @"type": @"button", @"label": @"Go", @"enabled": @NO }],
    @[@{ @"id": @"more", @"type": @"button", @"label": @"More" }],
  ]) {
    [manager applyToolbarItemsFromOptions:searchOptions(trailing) toWindow:window identifier:@"brightness-probe"];
    assert(toolbarItem(@"search") == search);
    assert([searchField.stringValue isEqual:@"typed"]);
    NSMutableArray *expected = [NSMutableArray arrayWithObjects:@"legend.toolbar.search", NSToolbarFlexibleSpaceItemIdentifier, nil];
    for (NSDictionary *item in trailing) [expected addObject:[@"legend.toolbar." stringByAppendingString:item[@"id"]]];
    assert([[window.toolbar.items valueForKey:@"itemIdentifier"] isEqualToArray:expected]);
  }
  assert(!toolbarItem(@"go"));
  [manager applyToolbarItemsFromOptions:searchOptions(@[@{ @"id": @"more", @"type": @"button", @"label": @"More", @"enabled": @NO }]) toWindow:window identifier:@"brightness-probe"];
  assert(!toolbarItem(@"more").enabled);
  // A moved item is the same item, so a focused search field keeps its text, focus and selection, and an empty
  // collapsing one stays expanded.
  NSDictionary *goItem = @{ @"id": @"go", @"type": @"button", @"label": @"Go" };
  [window orderFrontRegardless];
  for (NSDictionary *searchItem in @[@{ @"id": @"search", @"type": @"search" }, @{ @"id": @"search", @"type": @"search", @"collapses": @YES }]) {
    BOOL collapses = [searchItem[@"collapses"] boolValue];
    [manager applyToolbarItemsFromOptions:@{ @"windowStyle": @{ @"toolbarItems": @[goItem, searchItem] } } toWindow:window identifier:@"brightness-probe"];
    [window layoutIfNeeded];
    search = toolbarItem(@"search");
    searchField = ((NSSearchToolbarItem *)search).searchField;
    if (collapses) {
      [(NSSearchToolbarItem *)search beginSearchInteraction];
      WaitForEditor(searchField);
    } else {
      searchField.stringValue = @"moved";
      assert([window makeFirstResponder:searchField]);
    }
    assert(searchField.currentEditor && window.firstResponder == searchField.currentEditor);
    NSRange selection = collapses ? NSMakeRange(0, 0) : NSMakeRange(2, 1);
    searchField.currentEditor.selectedRange = selection;
    NSUInteger eventCount = events.count;
    [manager applyToolbarItemsFromOptions:@{ @"windowStyle": @{ @"toolbarItems": @[searchItem, goItem] } } toWindow:window identifier:@"brightness-probe"];
    assert(toolbarItem(@"search") == search);
    assert([searchField.stringValue isEqual:collapses ? @"" : @"moved"]);
    assert(searchField.currentEditor && window.firstResponder == searchField.currentEditor);
    assert(NSEqualRanges(searchField.currentEditor.selectedRange, selection));
    assert(events.count == eventCount);
    if (collapses) {
      [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.3]];
      assert(!searchField.isHiddenOrHasHiddenAncestor && NSWidth(searchField.frame) > LegendToolbarSearchCollapsedSize);
    }
    assert([[window.toolbar.items valueForKey:@"itemIdentifier"] isEqualToArray:(@[NSToolbarFlexibleSpaceItemIdentifier, @"legend.toolbar.search", @"legend.toolbar.go"])]);
  }
  // A collapsing search item is AppKit's NSSearchToolbarItem, so NSToolbar moves its neighbour aside as it expands.
  [manager applyToolbarItemsFromOptions:@{ @"windowStyle": @{ @"toolbarItems": @[@{ @"id": @"sync", @"type": @"progress", @"label": @"Sync", @"value": @0.5 }, @{ @"id": @"search", @"type": @"search", @"collapses": @YES, @"width": @240 }] } } toWindow:window identifier:@"brightness-probe"];
  [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.3]];
  assert([toolbarItem(@"search") isKindOfClass:NSSearchToolbarItem.class]);
  NSSearchToolbarItem *collapsing = (NSSearchToolbarItem *)toolbarItem(@"search");
  NSView *neighbour = toolbarItem(@"sync").view;
  NSRect (^frameInWindow)(NSView *) = ^NSRect(NSView *view) { return [view convertRect:view.bounds toView:nil]; };
  assert(neighbour && collapsing.searchField.isHiddenOrHasHiddenAncestor);
  [collapsing beginSearchInteraction];
  for (int sample = 0; sample < 25; sample++) {
    [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.03]];
    assert(!NSIntersectsRect(frameInWindow(neighbour), frameInWindow(collapsing.searchField)));
  }
  assert(!collapsing.searchField.isHiddenOrHasHiddenAncestor && NSWidth(frameInWindow(collapsing.searchField)) >= 240);
  [collapsing endSearchInteraction];
  [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.5]];
  assert(collapsing.searchField.isHiddenOrHasHiddenAncestor);
  // A disabled button item stays disabled through AppKit's toolbar validation and enables again when the option flips.
  for (NSNumber *enabled in @[@NO, @YES, @NO]) {
    [manager applyToolbarItemsFromOptions:@{ @"windowStyle": @{ @"toolbarItems": @[@{ @"id": @"fetch", @"type": @"button", @"label": @"Fetch", @"systemImageName": @"arrow.down", @"enabled": enabled }] } } toWindow:window identifier:@"brightness-probe"];
    [window.toolbar validateVisibleItems];
    assert(toolbarItem(@"fetch").enabled == enabled.boolValue);
  }
  // A progress item updates its value in place: the same item and indicator, switching between determinate and not.
  NSDictionary *(^progressOptions)(id) = ^NSDictionary *(id value) {
    return @{ @"windowStyle": @{ @"toolbarItems": @[@{ @"id": @"sync", @"type": @"progress", @"label": @"Sync", @"value": value }, @{ @"id": @"bar", @"type": @"progress", @"variant": @"spinner" }] } };
  };
  [manager applyToolbarItemsFromOptions:progressOptions(@0.25) toWindow:window identifier:@"brightness-probe"];
  NSToolbarItem *sync = toolbarItem(@"sync");
  NSProgressIndicator *syncIndicator = (NSProgressIndicator *)sync.view;
  assert([syncIndicator isKindOfClass:NSProgressIndicator.class] && syncIndicator.style == NSProgressIndicatorStyleBar);
  assert(!syncIndicator.indeterminate && syncIndicator.doubleValue == 0.25 && [syncIndicator.accessibilityLabel isEqual:@"Sync"]);
  NSProgressIndicator *spinner = (NSProgressIndicator *)toolbarItem(@"bar").view;
  assert(spinner.style == NSProgressIndicatorStyleSpinning && spinner.indeterminate);
  for (id value in @[@0.5, NSNull.null, @1]) {
    [manager applyToolbarItemsFromOptions:progressOptions(value) toWindow:window identifier:@"brightness-probe"];
    assert(toolbarItem(@"sync") == sync && sync.view == syncIndicator);
    assert(syncIndicator.indeterminate == (value == NSNull.null));
    if (value != NSNull.null) assert(syncIndicator.doubleValue == [value doubleValue]);
  }
  // A popup item is an NSPopUpButton showing the current value; trailing actions report menu actions and keep the value.
  NSDictionary *(^popupOptions)(NSString *) = ^NSDictionary *(NSString *value) {
    return @{ @"windowStyle": @{ @"toolbarItems": @[@{ @"id": @"branch", @"type": @"popup", @"label": @"Branch", @"enabled": @YES, @"selectedValue": value,
      @"options": @[@{ @"value": @"main", @"label": @"main", @"systemImageName": @"arrow.triangle.branch" }, @{ @"value": @"dev", @"label": @"dev" }],
      @"menuItems": @[@{ @"id": @"new-branch", @"title": @"New Branch…" }] }] } };
  };
  [manager applyToolbarItemsFromOptions:popupOptions(@"dev") toWindow:window identifier:@"brightness-probe"];
  NSToolbarItem *branch = toolbarItem(@"branch");
  NSPopUpButton *branchPopup = (NSPopUpButton *)branch.view;
  assert([branchPopup isKindOfClass:NSPopUpButton.class] && !branchPopup.pullsDown);
  assert([branchPopup.titleOfSelectedItem isEqual:@"dev"] && branchPopup.numberOfItems == 4 && branchPopup.itemArray[2].isSeparatorItem);
  [events removeAllObjects];
  [branchPopup selectItemAtIndex:0];
  [branchPopup sendAction:branchPopup.action to:branchPopup.target];
  assert([events.lastObject[@"type"] isEqual:@"toolbarSelectionChanged"] && [events.lastObject[@"value"] isEqual:@"main"] && [events.lastObject[@"itemId"] isEqual:@"branch"]);
  [branchPopup selectItemAtIndex:3];
  [branchPopup sendAction:branchPopup.action to:branchPopup.target];
  assert([events.lastObject[@"type"] isEqual:@"toolbarMenuAction"] && [events.lastObject[@"action"][@"itemId"] isEqual:@"new-branch"]);
  assert(events.count == 2 && [branchPopup.titleOfSelectedItem isEqual:@"main"]);
  for (NSString *value in @[@"main", @"dev"]) {
    [manager applyToolbarItemsFromOptions:popupOptions(value) toWindow:window identifier:@"brightness-probe"];
    assert(toolbarItem(@"branch") == branch && branch.view == branchPopup && [branchPopup.titleOfSelectedItem isEqual:value]);
  }
  // A subtitle sits under the title; an empty one removes it.
  for (NSString *subtitle in @[@"main ↑1", @""]) {
    [manager setWindowOptions:@"brightness-probe" optionsJson:SparkJSON(@{ @"subtitle": subtitle }) resolve:^(id) {} reject:^(NSString *, NSString *, NSError *) { assert(false); }];
    assert([window.subtitle isEqual:subtitle]);
  }
  // Tabbing mode and identifier reach NSWindow; omitting them keeps the current values.
  [manager setWindowOptions:@"brightness-probe" optionsJson:SparkJSON(@{ @"tabbingMode": @"preferred", @"tabbingIdentifier": @"review" }) resolve:^(id) {} reject:^(NSString *, NSString *, NSError *) { assert(false); }];
  assert(window.tabbingMode == NSWindowTabbingModePreferred && [window.tabbingIdentifier isEqual:@"review"]);
  [manager setWindowOptions:@"brightness-probe" optionsJson:SparkJSON(@{ @"tabbingMode": @"disallowed" }) resolve:^(id) {} reject:^(NSString *, NSString *, NSError *) { assert(false); }];
  assert(window.tabbingMode == NSWindowTabbingModeDisallowed && [window.tabbingIdentifier isEqual:@"review"]);
  [manager setWindowOptions:@"brightness-probe" optionsJson:SparkJSON(@{ @"tabbingMode": @"automatic" }) resolve:^(id) {} reject:^(NSString *, NSString *, NSError *) { assert(false); }];
  assert(window.tabbingMode == NSWindowTabbingModeAutomatic);
  // Re-sending window options (identical or changed title bar options) keeps the frame and size limits.
  LegendWindowRegistry.sharedRegistry.windows[@"brightness-probe"] = window;
  window.minSize = NSMakeSize(600, 400);
  [window setFrame:NSMakeRect(40, 40, 900, 450) display:YES];
  NSRect titleBarFrame = window.frame;
  NSSize titleBarMinSize = window.minSize;
  NSDictionary *gitTitleBar = @{ @"appearance": @"system", @"contentLayoutMode": @"fullSize", @"titlebarAppearsTransparent": @YES, @"titleVisibility": @"visible" };
  for (NSDictionary *titleBarStyle in @[gitTitleBar, gitTitleBar, @{ @"contentLayoutMode": @"fullSize", @"titlebarAppearsTransparent": @NO, @"titleVisibility": @"hidden" }, gitTitleBar]) {
    CallWindow(module, @"options", @{ @"id": @"brightness-probe", @"options": @{ @"appearance": @"system", @"title": @"Probe" } });
    [manager setWindowOptions:@"brightness-probe" optionsJson:SparkJSON(@{ @"windowStyle": titleBarStyle }) resolve:^(id) {} reject:^(NSString *, NSString *, NSError *) { assert(false); }];
    [window layoutIfNeeded];
    assert(NSEqualRects(window.frame, titleBarFrame));
    assert(NSEqualSizes(window.minSize, titleBarMinSize));
  }
  [window close];
  puts("Window manager controls passed");
} }
