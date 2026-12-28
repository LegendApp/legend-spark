#import "RNSidebarSplitViewComponent.h"
#import "RNSparkLayoutDirection.h"

#import <react/renderer/components/RNSparkUISpec/ComponentDescriptors.h>
#import <react/renderer/components/RNSparkUISpec/EventEmitters.h>
#import <react/renderer/components/RNSparkUISpec/Props.h>
#import <react/renderer/components/RNSparkUISpec/RCTComponentViewHelpers.h>

#if TARGET_OS_OSX
#import "RNSparkSplitViewUpdates.h"
#import <CoreImage/CoreImage.h>
#import <QuartzCore/QuartzCore.h>
#import <React/RCTConstants.h>
#import <React/RCTRootView.h>
#import <objc/runtime.h>
#endif

using namespace facebook::react;

#if TARGET_OS_OSX
@interface RNSidebarSplitViewTitlebarMaterialContainerView : NSView
@end

@implementation RNSidebarSplitViewTitlebarMaterialContainerView
- (nullable NSView *)hitTest:(NSPoint)point
{
  return nil;
}
@end

static NSAppearance *RNSidebarSplitViewAppearanceForName(NSString *appearanceName)
{
  if ([appearanceName isEqualToString:@"light"]) {
    return [NSAppearance appearanceNamed:NSAppearanceNameAqua];
  }

  if ([appearanceName isEqualToString:@"dark"]) {
    return [NSAppearance appearanceNamed:NSAppearanceNameDarkAqua];
  }

  return nil;
}

static NSColor *RNSidebarSplitViewColorFromHexString(NSString *value)
{
  if (![value isKindOfClass:NSString.class] || value.length == 0) {
    return nil;
  }

  NSString *hex = [value hasPrefix:@"#"] ? [value substringFromIndex:1] : value;
  if (hex.length != 6 && hex.length != 8) {
    return nil;
  }

  unsigned long long raw = 0;
  NSScanner *scanner = [NSScanner scannerWithString:hex];
  if (![scanner scanHexLongLong:&raw]) {
    return nil;
  }

  CGFloat red = 0;
  CGFloat green = 0;
  CGFloat blue = 0;
  CGFloat alpha = 1;
  if (hex.length == 8) {
    red = ((raw >> 24) & 0xff) / 255.0;
    green = ((raw >> 16) & 0xff) / 255.0;
    blue = ((raw >> 8) & 0xff) / 255.0;
    alpha = (raw & 0xff) / 255.0;
  } else {
    red = ((raw >> 16) & 0xff) / 255.0;
    green = ((raw >> 8) & 0xff) / 255.0;
    blue = (raw & 0xff) / 255.0;
  }

  return [NSColor colorWithSRGBRed:red green:green blue:blue alpha:alpha];
}

static CGFloat RNSidebarSplitViewClampedUnitValue(CGFloat value)
{
  return MIN(MAX(0, value), 1);
}

static BOOL RNSidebarSplitViewWidthChanged(CGFloat previous, CGFloat next, CGFloat measured)
{
  return fabs(previous - next) >= 0.5 && fabs(measured - next) >= 0.5;
}

static NSVisualEffectMaterial RNSidebarSplitViewMaterialForName(NSString *value)
{
  if ([value isEqualToString:@"hudWindow"]) {
    return NSVisualEffectMaterialHUDWindow;
  }
  if ([value isEqualToString:@"sidebar"]) {
    return NSVisualEffectMaterialSidebar;
  }
  if ([value isEqualToString:@"windowBackground"]) {
    return NSVisualEffectMaterialWindowBackground;
  }
  if ([value isEqualToString:@"titlebar"]) {
    return NSVisualEffectMaterialTitlebar;
  }
  if ([value isEqualToString:@"glass"] || [value isEqualToString:@"headerView"]) {
    if (@available(macOS 10.14, *)) {
      return NSVisualEffectMaterialHeaderView;
    }
    return NSVisualEffectMaterialTitlebar;
  }
  return NSVisualEffectMaterialTitlebar;
}

static NSView *RNSidebarSplitViewCreateColorOverlay(NSRect frame, NSColor *color, CGFloat opacity)
{
  NSView *overlayView = [[NSView alloc] initWithFrame:frame];
  overlayView.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
  overlayView.wantsLayer = YES;
  overlayView.layer.backgroundColor = [color colorWithAlphaComponent:opacity].CGColor;
  return overlayView;
}

static NSView *RNSidebarSplitViewCreateMaterialContainer(NSRect frame, NSView *materialView, NSColor *overlayColor, CGFloat overlayOpacity)
{
  RNSidebarSplitViewTitlebarMaterialContainerView *containerView =
    [[RNSidebarSplitViewTitlebarMaterialContainerView alloc] initWithFrame:frame];
  containerView.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
  containerView.wantsLayer = YES;
  containerView.layer.backgroundColor = NSColor.clearColor.CGColor;
  containerView.layer.masksToBounds = YES;

  if (materialView) {
    [containerView addSubview:materialView];
  }
  if (overlayColor && overlayOpacity > 0) {
    [containerView addSubview:RNSidebarSplitViewCreateColorOverlay(containerView.bounds, overlayColor, overlayOpacity)];
  }

  return containerView;
}

API_AVAILABLE(macos(26.0))
static NSView *RNSidebarSplitViewCreateGlassMaterialView(NSRect frame, NSColor *overlayColor, CGFloat overlayOpacity, BOOL overscanBottom = NO)
{
  CGFloat overscan = 48;
  CGFloat bottom = overscanBottom ? overscan : 0;
  NSRect glassFrame = NSMakeRect(-overscan, -bottom, NSWidth(frame) + (overscan * 2), NSHeight(frame) + overscan + bottom);
  NSGlassEffectView *glassView = [[NSGlassEffectView alloc] initWithFrame:glassFrame];
  glassView.cornerRadius = 0;
  glassView.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
  glassView.wantsLayer = YES;
  glassView.layer.backgroundColor = NSColor.clearColor.CGColor;
  return RNSidebarSplitViewCreateMaterialContainer(frame, glassView, overlayColor, overlayOpacity);
}

static NSView *RNSidebarSplitViewCreateTitlebarMaterialView(NSString *materialName,
                                                            NSRect frame,
                                                            NSColor *overlayColor,
                                                            CGFloat overlayOpacity)
{
  if ([materialName isEqualToString:@"glass"]) {
    if (@available(macOS 26.0, *)) {
      return RNSidebarSplitViewCreateGlassMaterialView(frame, overlayColor, overlayOpacity);
    }
  }

  NSVisualEffectView *effectView = [[NSVisualEffectView alloc] initWithFrame:NSMakeRect(0, 0, NSWidth(frame), NSHeight(frame))];
  effectView.material = RNSidebarSplitViewMaterialForName(materialName);
  effectView.blendingMode = NSVisualEffectBlendingModeWithinWindow;
  effectView.state = NSVisualEffectStateFollowsWindowActiveState;
  effectView.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
  effectView.wantsLayer = YES;
  effectView.layer.backgroundColor = NSColor.clearColor.CGColor;
  return RNSidebarSplitViewCreateMaterialContainer(frame, effectView, overlayColor, overlayOpacity);
}

static NSView *RNSidebarSplitViewCreateBackgroundBlurView(NSRect frame, CGFloat radius)
{
  RNSidebarSplitViewTitlebarMaterialContainerView *blurView =
    [[RNSidebarSplitViewTitlebarMaterialContainerView alloc] initWithFrame:frame];
  blurView.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
  blurView.wantsLayer = YES;
  blurView.layerUsesCoreImageFilters = YES;
  blurView.layer.backgroundColor = NSColor.clearColor.CGColor;

  CIFilter *blurFilter = [CIFilter filterWithName:@"CIGaussianBlur"];
  [blurFilter setDefaults];
  [blurFilter setValue:@(radius) forKey:kCIInputRadiusKey];
  blurView.layer.backgroundFilters = @[blurFilter];
  return blurView;
}

static void RNSidebarSplitViewApplySoftBottomEdgeMask(NSView *view)
{
  CAGradientLayer *maskLayer = [CAGradientLayer layer];
  maskLayer.frame = view.bounds;
  maskLayer.autoresizingMask = kCALayerWidthSizable | kCALayerHeightSizable;
  maskLayer.colors = @[
    (id)NSColor.whiteColor.CGColor,
    (id)NSColor.whiteColor.CGColor,
    (id)NSColor.clearColor.CGColor,
  ];
  maskLayer.locations = @[@0, @0.7, @1];
  maskLayer.startPoint = CGPointMake(0.5, 1);
  maskLayer.endPoint = CGPointMake(0.5, 0);
  view.layer.mask = maskLayer;
}

static void RNSidebarSplitViewApplyColorOverlay(NSView *view, NSColor *color, CGFloat opacity)
{
  if (color && opacity > 0) {
    CALayer *overlayLayer = [CALayer layer];
    overlayLayer.frame = view.bounds;
    overlayLayer.autoresizingMask = kCALayerWidthSizable | kCALayerHeightSizable;
    overlayLayer.backgroundColor = [color colorWithAlphaComponent:opacity].CGColor;
    [view.layer addSublayer:overlayLayer];
  }
}

// Pane containers are transparent, so a thin divider showed the window's (white) background through it,
// which is invisible in light mode and a bright stripe in dark mode. Paint it opaquely with semantic colors
// that resolve against the drawing appearance.
@interface RNSidebarSplitViewNativeSplitView : NSSplitView
/// YES while the user drags a divider.
@property (nonatomic, readonly) BOOL trackingDivider;
/// Replaces the window-color gap and its hairline when set. Clear draws nothing.
@property (nonatomic, strong) NSColor *customDividerColor;
@end

@implementation RNSidebarSplitViewNativeSplitView

// NSSplitView only receives mouseDown: on a divider, and tracks the whole drag inside it.
- (void)mouseDown:(NSEvent *)event
{
  _trackingDivider = YES;
  [super mouseDown:event];
  _trackingDivider = NO;
}

// While a divider drags, panes resize under a still cursor and pane edges pass beneath it. React views take
// hover from a window hit test, so claiming the hit here keeps rows from flickering hover states (and starting
// their hover animations) every frame of the drag.
- (NSView *)hitTest:(NSPoint)point
{
  if (_trackingDivider) {
    return NSPointInRect([self convertPoint:point fromView:self.superview], self.bounds) ? self : nil;
  }
  return [super hitTest:point];
}

- (NSColor *)dividerColor
{
  return NSColor.separatorColor;
}

- (void)drawDividerInRect:(NSRect)rect
{
  // AppKit hands a sidebar's divider a 0.5pt hairline rect but still reserves the full dividerThickness. The
  // other half of the gap is left to the split view's own backing, which shows as a bright column in dark mode.
  // Paint the whole gap, then the hairline.
  NSRect gap = rect;
  if (self.vertical) {
    gap.size.width = MAX(rect.size.width, self.dividerThickness);
  } else {
    gap.size.height = MAX(rect.size.height, self.dividerThickness);
  }
  if (_customDividerColor) {
    [_customDividerColor setFill];
    NSRectFillUsingOperation(gap, NSCompositingOperationSourceOver);
    return;
  }
  [NSColor.windowBackgroundColor setFill];
  NSRectFill(gap);
  [self.dividerColor setFill];
  NSRectFillUsingOperation(rect, NSCompositingOperationSourceOver);
}
@end

// Hosts a React pane. Fabric lays panes out in split-view coordinates, so measure() matches the screen.
// The host's bounds start wherever the pane's frame starts, so the pane always draws at the AppKit pane's
// origin: a Fabric commit still carrying an origin from before a divider move cannot shift it sideways.
@interface RNSidebarSplitViewPaneHost : NSView
@end

@implementation RNSidebarSplitViewPaneHost
- (BOOL)isFlipped
{
  return YES;
}

- (void)didAddSubview:(NSView *)subview
{
  [super didAddSubview:subview];
  [[NSNotificationCenter defaultCenter] addObserver:self
                                           selector:@selector(paneFrameDidChange:)
                                               name:NSViewFrameDidChangeNotification
                                             object:subview];
  [self setBoundsOrigin:subview.frame.origin];
}

- (void)willRemoveSubview:(NSView *)subview
{
  [[NSNotificationCenter defaultCenter] removeObserver:self name:NSViewFrameDidChangeNotification object:subview];
  [super willRemoveSubview:subview];
}

- (void)paneFrameDidChange:(NSNotification *)notification
{
  [self setBoundsOrigin:((NSView *)notification.object).frame.origin];
}
@end

// List and content panes are opaque in the window background color, as AppKit panes are. React content
// follows a native resize one commit later; until then the newly exposed strip matches the window instead
// of showing a white stripe. The sidebar container stays clear so its native material shows.
// A custom divider color replaces that fill, so a clear divider leaves the panes clear too.
@interface RNSidebarSplitViewPaneView : NSView
@property (nonatomic, strong) NSColor *fillColor;
@end

@implementation RNSidebarSplitViewPaneView
- (BOOL)wantsUpdateLayer
{
  return YES;
}

- (void)updateLayer
{
  self.layer.backgroundColor = (_fillColor ?: NSColor.windowBackgroundColor).CGColor;
}

- (void)viewDidChangeEffectiveAppearance
{
  [super viewDidChangeEffectiveAppearance];
  self.needsDisplay = YES;
}
@end

static char RNSidebarSplitViewStartupKey;

// NSSplitViewController answers a divider double-click by snapping the pane beside it to its minimum or maximum
// thickness (the shouldCollapse...forDoubleClick delegate is deprecated and never called). The snap bypasses the
// layout flow React panes follow, and a sidebar here collapses only through the explicit toggle, so swallow it.
// Dragging a divider is unaffected.
@interface RNSidebarSplitViewController : NSSplitViewController
- (void)setSharedGlassWindow:(NSWindow *)window;
@end

// Use the existing View command while the shared-glass split is in the key window.
static NSMenuItem *RNSidebarSplitViewFindSidebarCommand(NSMenu *menu)
{
  for (NSMenuItem *item in menu.itemArray) {
    if (item.action == @selector(toggleSidebar:) && item.target == nil) {
      return item;
    }
    NSMenuItem *child = RNSidebarSplitViewFindSidebarCommand(item.submenu);
    if (child) {
      return child;
    }
  }
  return nil;
}

@implementation RNSidebarSplitViewController {
  __weak NSWindow *_sharedGlassWindow;
  __weak NSMenuItem *_sidebarCommand;
  NSString *_sidebarCommandTitle;
}

- (void)splitView:(NSSplitView *)splitView doubleClickedOnDividerAtIndex:(NSInteger)dividerIndex
{
}

- (void)restoreSidebarCommand:(NSNotification *)notification
{
  NSMenuItem *item = _sidebarCommand;
  if (item.target == self) {
    item.action = @selector(toggleSidebar:);
    item.target = nil;
    item.title = _sidebarCommandTitle;
    [item.menu update];
  }
  _sidebarCommand = nil;
  _sidebarCommandTitle = nil;
}

- (void)bindSidebarCommand:(NSNotification *)notification
{
  if (!_sharedGlassWindow.isKeyWindow || _sidebarCommand) {
    return;
  }
  NSMenuItem *item = RNSidebarSplitViewFindSidebarCommand(NSApp.mainMenu);
  _sidebarCommand = item;
  _sidebarCommandTitle = item.title;
  item.target = self;
  item.action = @selector(toggleSharedGlassSidebar:);
  [item.menu update];
}

- (void)setSharedGlassWindow:(NSWindow *)window
{
  NSWindow *previous = _sharedGlassWindow;
  if (previous == window) {
    return;
  }
  NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
  if (previous) {
    [center removeObserver:self name:NSWindowDidBecomeKeyNotification object:previous];
    [center removeObserver:self name:NSWindowDidResignKeyNotification object:previous];
  }
  [self restoreSidebarCommand:nil];
  _sharedGlassWindow = window;
  if (window) {
    [center addObserver:self selector:@selector(bindSidebarCommand:) name:NSWindowDidBecomeKeyNotification object:window];
    [center addObserver:self selector:@selector(restoreSidebarCommand:) name:NSWindowDidResignKeyNotification object:window];
    [self bindSidebarCommand:nil];
  }
}

- (void)toggleSharedGlassSidebar:(id)sender
{
  if (_sharedGlassWindow.isKeyWindow) {
    NSSplitViewItem *sidebar = self.splitViewItems.firstObject;
    sidebar.animator.collapsed = !sidebar.collapsed;
  }
}

- (BOOL)validateUserInterfaceItem:(id<NSValidatedUserInterfaceItem>)item
{
  if (item == _sidebarCommand && _sharedGlassWindow.isKeyWindow) {
    _sidebarCommand.title = self.splitViewItems.firstObject.collapsed ? @"Show Sidebar" : @"Hide Sidebar";
    return YES;
  }
  return [super validateUserInterfaceItem:item];
}
@end

// A waiting startup shell still finishes for a fallback screen, which has no split view.
static BOOL RNSidebarSplitViewContainsSplitView(NSView *view)
{
  if ([view isKindOfClass:RNSidebarSplitViewComponent.class]) return YES;
  for (NSView *subview in view.subviews) {
    if (RNSidebarSplitViewContainsSplitView(subview)) return YES;
  }
  return NO;
}

// Startup must stay entirely in AppKit: constructing a Fabric view here would
// read React feature flags before RCTReactNativeFactory configures them.
@interface RNSidebarSplitViewStartupView : NSView
- (instancetype)initWithFrame:(NSRect)frame configuration:(NSDictionary *)configuration;
@property (nonatomic, weak) NSView *reactRoot;
@property (nonatomic, copy) void (^installReactRoot)(void);
@property (nonatomic, readonly) BOOL waitsForReady;
- (void)finish;
@end

@implementation RNSidebarSplitViewStartupView {
  NSSplitViewController *_controller;
  NSView *_sidebar;
  NSView *_content;
  NSView *_titlebarMaterial;
  CGFloat _sidebarWidth;
  CGFloat _contentMinWidth;
  BOOL _layingOut;
  CGFloat _titlebarHeight;
}

- (instancetype)initWithFrame:(NSRect)frame configuration:(NSDictionary *)configuration
{
  if (self = [super initWithFrame:frame]) {
    self.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    self.appearance = RNSidebarSplitViewAppearanceForName(configuration[@"appearance"]);
    _sidebarWidth = [configuration[@"sidebarWidth"] doubleValue];
    _contentMinWidth = [configuration[@"contentMinWidth"] doubleValue];
    _waitsForReady = [configuration[@"waitsForReady"] boolValue];
    NSColor *background = RNSidebarSplitViewColorFromHexString(configuration[@"backgroundColor"]);
    self.wantsLayer = YES;
    self.layer.backgroundColor = background.CGColor;

    _titlebarHeight = [configuration[@"contentTitlebarHeight"] doubleValue];
    if (_waitsForReady && _titlebarHeight <= 0) {
      // The cover cannot receive divider interactions. Only the live split needs a controller.
      if (![configuration[@"sidebarCollapsed"] boolValue]) {
        _sidebarWidth = MAX(_sidebarWidth, [configuration[@"sidebarMinWidth"] doubleValue]);
        NSVisualEffectView *material = [NSVisualEffectView new];
        material.material = NSVisualEffectMaterialSidebar;
        material.blendingMode = NSVisualEffectBlendingModeBehindWindow;
        _sidebar = material;
        [self addSubview:_sidebar];
      }
    } else {
      [self installStartupSplit:configuration background:background];
    }
    [[NSNotificationCenter defaultCenter] addObserver:self selector:@selector(splitViewDidMount:)
      name:@"LegendSidebarSplitViewDidMount" object:nil];
    [[NSNotificationCenter defaultCenter] addObserver:self selector:@selector(reactContentDidAppear:)
      name:RCTContentDidAppearNotification object:nil];
    [[NSNotificationCenter defaultCenter] addObserver:self selector:@selector(reactJavaScriptDidFailToLoad:)
      name:RCTJavaScriptDidFailToLoadNotification object:nil];
    [self layout];
  }
  return self;
}

- (void)installStartupSplit:(NSDictionary *)configuration background:(NSColor *)background
{
  NSRect frame = self.bounds;
  _sidebar = [NSView new];
  _content = [NSView new];
  _sidebar.wantsLayer = YES;
  _content.wantsLayer = YES;
  // AppKit supplies the sidebar material; an opaque fill hides its backdrop.
  _sidebar.layer.backgroundColor = NSColor.clearColor.CGColor;
  _content.layer.backgroundColor = background.CGColor;
  _sidebar.layer.zPosition = 10;
  NSViewController *sidebarController = [NSViewController new];
  NSViewController *contentController = [NSViewController new];
  sidebarController.view = _sidebar;
  contentController.view = _content;
  NSSplitViewItem *sidebarItem = [NSSplitViewItem sidebarWithViewController:sidebarController];
  NSSplitViewItem *contentItem = [NSSplitViewItem splitViewItemWithViewController:contentController];
  sidebarItem.minimumThickness = [configuration[@"sidebarMinWidth"] doubleValue];
  sidebarItem.preferredThicknessFraction = 0.26;
  sidebarItem.canCollapse = YES;
  sidebarItem.collapsed = [configuration[@"sidebarCollapsed"] boolValue];
  contentItem.minimumThickness = _contentMinWidth;
  contentItem.canCollapse = NO;
  sidebarItem.allowsFullHeightLayout = YES;
  contentItem.allowsFullHeightLayout = YES;

  _controller = [RNSidebarSplitViewController new];
  _controller.minimumThicknessForInlineSidebars = 0;
  _controller.splitView.vertical = YES;
  _controller.splitView.dividerStyle = NSSplitViewDividerStyleThin;
  [_controller addSplitViewItem:sidebarItem];
  [_controller addSplitViewItem:contentItem];
  _controller.view.frame = self.bounds;
  _controller.view.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
  [self addSubview:_controller.view];

  if (_titlebarHeight > 0) {
    _titlebarMaterial = RNSidebarSplitViewCreateTitlebarMaterialView(
      @"glass", NSMakeRect(0, 0, NSWidth(frame), _titlebarHeight), background,
      [configuration[@"appearance"] isEqualToString:@"dark"] ? 0 : 0.1);
    [_content addSubview:_titlebarMaterial];
  }
}

- (void)layout
{
  [super layout];
  if (!_controller) {
    CGFloat width = MIN(_sidebarWidth, MAX(0, NSWidth(self.bounds) - _contentMinWidth - 1));
    BOOL rtl = self.userInterfaceLayoutDirection == NSUserInterfaceLayoutDirectionRightToLeft;
    _sidebar.frame = NSMakeRect(rtl ? NSWidth(self.bounds) - width : 0, 0, width, NSHeight(self.bounds));
    return;
  }
  if (_layingOut) {
    return;
  }
  _layingOut = YES;
  _controller.view.frame = self.bounds;
  CGFloat sidebarWidth = MIN(_sidebarWidth,
    MAX(0, NSWidth(self.bounds) - _contentMinWidth - _controller.splitView.dividerThickness));
  // Setting a positive divider position reopens a collapsed AppKit sidebar.
  if (!_controller.splitViewItems.firstObject.collapsed) {
    [_controller.splitView setPosition:sidebarWidth ofDividerAtIndex:0];
  }
  [_controller.splitView adjustSubviews];
  [_controller.view layoutSubtreeIfNeeded];
  NSRect contentFrame = [_controller.view convertRect:_controller.view.bounds toView:_content];
  CGFloat height = MIN(_titlebarHeight, NSHeight(contentFrame));
  _titlebarMaterial.frame = NSMakeRect(NSMinX(contentFrame),
    _content.isFlipped ? NSMinY(contentFrame) : NSMaxY(contentFrame) - height,
    NSWidth(contentFrame), height);
  _layingOut = NO;
}

- (void)splitViewDidMount:(NSNotification *)notification
{
  NSView *mountedView = notification.object;
  if (self.window && [mountedView isDescendantOf:self.reactRoot]) {
    // Leave the Fabric/AppKit layout transaction before reparenting its root.
    dispatch_async(dispatch_get_main_queue(), ^{ [self finish]; });
  }
}

- (void)reactContentDidAppear:(NSNotification *)notification
{
  NSView *root = self.reactRoot;
  id content = notification.object;
  // Fabric also posts this for a fallback screen that has no split view.
  if (root && [content isKindOfClass:NSView.class] && [content isDescendantOf:root] &&
      !(_waitsForReady && RNSidebarSplitViewContainsSplitView(root))) {
    [self finish];
  }
}

- (void)reactJavaScriptDidFailToLoad:(NSNotification *)notification
{
  dispatch_async(dispatch_get_main_queue(), ^{ [self finish]; });
}

- (void)finish
{
  if (!self.window || !self.installReactRoot) {
    return;
  }
  NSWindow *window = self.window;
  NSResponder *firstResponder = window.firstResponder;
  void (^installRoot)(void) = self.installReactRoot;
  self.installReactRoot = nil;
  [self removeFromSuperview];
  objc_setAssociatedObject(window, &RNSidebarSplitViewStartupKey, nil, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
  // Removing the placeholder split clears AppKit's sidebar association. Reattach
  // the live root before the next draw so its split registers with the window.
  installRoot();
  // Installing a content view controller in a visible window can focus its first
  // key view. Preserve the previous focus, including an unfocused window, so the
  // handoff does not introduce a focus ring or steal focus from an input.
  if ([firstResponder isKindOfClass:NSView.class] && ((NSView *)firstResponder).window != window) {
    firstResponder = nil;
  }
  [window makeFirstResponder:firstResponder];
}

- (void)dealloc
{
  [[NSNotificationCenter defaultCenter] removeObserver:self];
}

@end
#endif

#if TARGET_OS_OSX
@interface RNSidebarSplitViewComponent () <RCTSidebarSplitViewViewProtocol>
@end
#else
@interface RNSidebarSplitViewComponent () <RCTSidebarSplitViewViewProtocol>
@end
#endif

@implementation RNSidebarSplitViewComponent {
#if TARGET_OS_OSX
  RNSidebarSplitViewController *_splitViewController;
  NSViewController *_sidebarViewController;
  NSViewController *_contentViewController;
  NSViewController *_listViewController;
  NSViewController *_inspectorViewController;
  NSSplitViewItem *_sidebarItem;
  NSSplitViewItem *_contentItem;
  NSSplitViewItem *_listItem;
  NSSplitViewItem *_inspectorItem;
  NSView *_sidebarContainer;
  NSView *_contentContainer;
  NSView *_listContainer;
  NSView *_inspectorContainer;
  NSView *_sidebarHost;
  NSView *_contentHost;
  NSView *_listHost;
  NSView *_inspectorHost;
  RCTUIView<RCTComponentViewProtocol> *_sidebarReactView;
  RCTUIView<RCTComponentViewProtocol> *_contentReactView;
  RCTUIView<RCTComponentViewProtocol> *_listReactView;
  RCTUIView<RCTComponentViewProtocol> *_inspectorReactView;
  id _resizeObserver;
  LayoutMetrics _currentLayoutMetrics;
  LayoutMetrics _sidebarReactLayoutMetrics;
  LayoutMetrics _contentReactLayoutMetrics;
  LayoutMetrics _listReactLayoutMetrics;
  LayoutMetrics _inspectorReactLayoutMetrics;
  CGFloat _sidebarMinWidth;
  CGFloat _sidebarWidth;
  CGFloat _contentMinWidth;
  CGFloat _listMinWidth;
  CGFloat _listWidth;
  BOOL _hasList;
  CGFloat _inspectorMinWidth;
  CGFloat _inspectorWidth;
  BOOL _hasInspector;
  // The inspector's effective and prop collapsed states, owned like the sidebar's below.
  BOOL _inspectorCollapsed;
  BOOL _inspectorCollapsedProp;
  // Effective collapsed state, which React knows. Follows the prop when the prop changes and the sidebar item when
  // AppKit collapses it (toggleSidebar:, the toolbar button, ...); the latter is reported via onSidebarCollapsedChange.
  BOOL _sidebarCollapsed;
  // The last sidebarCollapsed prop. Only a change of the prop overrides the effective state, so a stale prop never
  // undoes a native toggle.
  BOOL _sidebarCollapsedProp;
  // Preferred widths seed the dividers once; afterwards the user's drag owns them.
  BOOL _needsPreferredDividerPositions;
  // Our own layout pass resizes subviews several times; only its final state is published.
  BOOL _layingOutSplitView;
  BOOL _splitViewPropsScheduled;
  CGFloat _lastSidebarWidth;
  CGFloat _lastContentWidth;
  CGFloat _lastListWidth;
  CGFloat _lastHeight;
  CGPoint _lastSidebarOrigin;
  CGPoint _lastContentOrigin;
  CGPoint _lastListOrigin;
  CGFloat _lastInspectorWidth;
  CGPoint _lastInspectorOrigin;
  BOOL _lastLayoutReady;
  BOOL _didPublishMount;
  BOOL _startupPending;
  NSString *_appearanceName;
  CGFloat _contentTitlebarHeight;
  NSString *_contentTitlebarMaterialName;
  NSString *_contentTitlebarOverlayColorValue;
  CGFloat _contentTitlebarOverlayOpacity;
  NSView *_contentTitlebarMaterialView;
  NSString *_sidebarTitlebarOverlayColorValue;
  CGFloat _sidebarTitlebarOverlayOpacity;
  NSView *_sidebarTitlebarMaterialView;
  NSString *_dividerColorValue;
  NSColor *_contentGlassTint;
  NSView *_contentGlassView;
  NSHashTable<NSView *> *_contentGlassUnclippedViews;
  BOOL _contentGlassUnderSidebar;
  NSColor *_sharedGlassTint;
  NSView *_sharedGlassView;
  NSSplitViewItemAccessoryViewController *_sidebarScrollEdgeAccessory API_AVAILABLE(macos(26.0));
  NSLayoutConstraint *_sidebarScrollEdgeHeight;
#else
  UIView *_sidebarContainer;
  UIView *_contentContainer;
#endif
}

- (instancetype)initWithFrame:(CGRect)frame
{
  if (self = [super initWithFrame:frame]) {
    _props = std::make_shared<const SidebarSplitViewProps>();

#if TARGET_OS_OSX
    _currentLayoutMetrics = EmptyLayoutMetrics;
    _sidebarReactLayoutMetrics = EmptyLayoutMetrics;
    _contentReactLayoutMetrics = EmptyLayoutMetrics;
    _listReactLayoutMetrics = EmptyLayoutMetrics;
    _inspectorReactLayoutMetrics = EmptyLayoutMetrics;
    _inspectorMinWidth = 220;
    _inspectorWidth = 0;
    _hasInspector = NO;
    _inspectorCollapsed = NO;
    _inspectorCollapsedProp = NO;
    _lastInspectorWidth = -1;
    _sidebarMinWidth = 180;
    _sidebarWidth = 0;
    _contentMinWidth = 320;
    _listMinWidth = 240;
    _listWidth = 0;
    _hasList = NO;
    _sidebarCollapsed = NO;
    _sidebarCollapsedProp = NO;
    _needsPreferredDividerPositions = YES;
    _layingOutSplitView = NO;
    _lastSidebarWidth = -1;
    _lastContentWidth = -1;
    _lastListWidth = -1;
    _lastHeight = -1;
    _lastLayoutReady = NO;
    _appearanceName = @"system";
    _contentTitlebarHeight = 0;
    _contentTitlebarMaterialName = @"none";
    _contentTitlebarOverlayOpacity = 0;
    _sidebarTitlebarOverlayOpacity = 0;
    _sidebarContainer = [NSView new];
    _contentContainer = [RNSidebarSplitViewPaneView new];
    _listContainer = [RNSidebarSplitViewPaneView new];
    _inspectorContainer = [RNSidebarSplitViewPaneView new];
    _inspectorContainer.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    _inspectorContainer.wantsLayer = YES;
    _inspectorContainer.layer.masksToBounds = YES;
    _sidebarContainer.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    _contentContainer.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    _listContainer.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    _sidebarContainer.wantsLayer = YES;
    _contentContainer.wantsLayer = YES;
    _listContainer.wantsLayer = YES;
    _sidebarContainer.layer.masksToBounds = NO;
    _contentContainer.layer.masksToBounds = NO;
    _listContainer.layer.masksToBounds = YES;
    _sidebarContainer.layer.zPosition = 10;
    _contentContainer.layer.zPosition = 0;
    _listContainer.layer.zPosition = 0;

    _sidebarHost = [RNSidebarSplitViewPaneHost new];
    _contentHost = [RNSidebarSplitViewPaneHost new];
    _listHost = [RNSidebarSplitViewPaneHost new];
    _inspectorHost = [RNSidebarSplitViewPaneHost new];
    for (NSView *host in @[ _sidebarHost, _contentHost, _listHost, _inspectorHost ]) {
      host.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    }
    [_sidebarContainer addSubview:_sidebarHost];
    [_contentContainer addSubview:_contentHost];
    [_listContainer addSubview:_listHost];
    [_inspectorContainer addSubview:_inspectorHost];

    _sidebarViewController = [NSViewController new];
    _contentViewController = [NSViewController new];
    _listViewController = [NSViewController new];
    _sidebarViewController.view = _sidebarContainer;
    _contentViewController.view = _contentContainer;
    _listViewController.view = _listContainer;
    _inspectorViewController = [NSViewController new];
    _inspectorViewController.view = _inspectorContainer;

    _sidebarItem = [NSSplitViewItem sidebarWithViewController:_sidebarViewController];
    _contentItem = [NSSplitViewItem splitViewItemWithViewController:_contentViewController];
    // Mail-style middle column. Inserted between sidebar and content only while a list pane is supplied.
    _listItem = [NSSplitViewItem contentListWithViewController:_listViewController];
    _sidebarItem.canCollapse = YES;
    _contentItem.canCollapse = NO;
    _listItem.canCollapse = NO;
    // Window resizes go to the content column; sidebar (260) and list keep their widths.
    _listItem.holdingPriority = NSLayoutPriorityDefaultLow + 1;
    // Trailing inspector (as in Xcode or Keynote), appended after the content only while an inspector pane is supplied.
    _inspectorItem = [NSSplitViewItem inspectorWithViewController:_inspectorViewController];
    _inspectorItem.canCollapse = YES;
    _inspectorItem.holdingPriority = NSLayoutPriorityDefaultLow + 1;
    [self updateSplitItemSizing];

    if (@available(macOS 11.0, *)) {
      _sidebarItem.allowsFullHeightLayout = YES;
      _contentItem.allowsFullHeightLayout = YES;
      _listItem.allowsFullHeightLayout = YES;
      _inspectorItem.allowsFullHeightLayout = YES;
    }

    _splitViewController = [RNSidebarSplitViewController new];
    _splitViewController.splitView = [RNSidebarSplitViewNativeSplitView new];
    _splitViewController.minimumThicknessForInlineSidebars = 0;
    _splitViewController.splitView.vertical = YES;
    _splitViewController.splitView.dividerStyle = NSSplitViewDividerStyleThin;
    _splitViewController.view.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    [_splitViewController addSplitViewItem:_sidebarItem];
    [_splitViewController addSplitViewItem:_contentItem];
    [self applyAppearance];

    __weak RNSidebarSplitViewComponent *weakSelf = self;
    _resizeObserver = [[NSNotificationCenter defaultCenter]
      addObserverForName:NSSplitViewDidResizeSubviewsNotification
                  object:_splitViewController.splitView
                   queue:NSOperationQueue.mainQueue
              usingBlock:^(__unused NSNotification *notification) {
                [weakSelf splitViewDidResize];
              }];

    [self addSubview:_splitViewController.view];
#else
    _sidebarContainer = [UIView new];
    _contentContainer = [UIView new];
    [self addSubview:_sidebarContainer];
    [self addSubview:_contentContainer];
#endif
  }
  return self;
}

#if TARGET_OS_OSX
- (BOOL)isFlipped
{
  return YES;
}

- (void)updateSplitItemSizing
{
  _sidebarItem.minimumThickness = MAX(120, _sidebarMinWidth);
  _sidebarItem.preferredThicknessFraction = 0.26;
  _contentItem.minimumThickness = MAX(240, _contentMinWidth);
  _listItem.minimumThickness = MAX(120, _listMinWidth);
  _inspectorItem.minimumThickness = MAX(120, _inspectorMinWidth);
}

- (void)updateInspectorItem
{
  BOOL installed = [_splitViewController.splitViewItems containsObject:_inspectorItem];
  if (_hasInspector && !installed) {
    [_splitViewController addSplitViewItem:_inspectorItem];
  } else if (!_hasInspector && installed) {
    [_splitViewController removeSplitViewItem:_inspectorItem];
  }
}

- (CGFloat)inspectorReserveWidth
{
  return _hasInspector && !_inspectorCollapsed ? _inspectorItem.minimumThickness + _splitViewController.splitView.dividerThickness : 0;
}

- (CGFloat)preferredInspectorWidthForBounds:(CGRect)bounds sidebarExtent:(CGFloat)sidebarExtent
{
  if (!_hasInspector || _inspectorCollapsed) {
    return 0;
  }
  CGFloat dividerThickness = _splitViewController.splitView.dividerThickness;
  CGFloat maxWidth = bounds.size.width - sidebarExtent - [self listReserveWidth] - _contentItem.minimumThickness - dividerThickness;
  CGFloat preferred = _inspectorWidth > 0 ? _inspectorWidth : _inspectorMinWidth;
  return MAX(0, MIN(MAX(_inspectorItem.minimumThickness, preferred), maxWidth));
}

/// The inspector's counterparts of updateSidebarCollapsed and adoptNativeSidebarCollapsed below.
- (void)updateInspectorCollapsed
{
  if (_inspectorItem.collapsed != _inspectorCollapsed) {
    _inspectorItem.collapsed = _inspectorCollapsed;
  }
}

- (void)adoptNativeInspectorCollapsed
{
  if (!_hasInspector || _inspectorItem.collapsed == _inspectorCollapsed) {
    return;
  }
  _inspectorCollapsed = _inspectorItem.collapsed;
  const auto eventEmitter = std::static_pointer_cast<const SidebarSplitViewEventEmitter>(_eventEmitter);
  if (eventEmitter) {
    eventEmitter->onInspectorCollapsedChange(SidebarSplitViewEventEmitter::OnInspectorCollapsedChange{
      .collapsed = static_cast<bool>(_inspectorCollapsed),
    });
  }
}

- (CGRect)inspectorPaneBounds
{
  CGRect bounds = _inspectorContainer.bounds;
  if (!_hasInspector || _inspectorItem.collapsed) {
    bounds.size.width = 0;
  }
  return bounds;
}

- (void)updateListItem
{
  BOOL installed = [_splitViewController.splitViewItems containsObject:_listItem];
  if (_hasList && !installed) {
    [_splitViewController insertSplitViewItem:_listItem atIndex:1];
  } else if (!_hasList && installed) {
    [_splitViewController removeSplitViewItem:_listItem];
  }
}

- (CGFloat)listReserveWidth
{
  return _hasList ? _listItem.minimumThickness + _splitViewController.splitView.dividerThickness : 0;
}

- (CGFloat)preferredSidebarWidthForBounds:(CGRect)bounds
{
  CGFloat dividerThickness = _splitViewController.splitView.dividerThickness;
  CGFloat maxSidebarWidth = bounds.size.width - _contentItem.minimumThickness - dividerThickness - [self listReserveWidth] - [self inspectorReserveWidth];
  CGFloat preferredSidebarWidth = _sidebarWidth > 0 ? _sidebarWidth : _sidebarMinWidth;
  CGFloat sidebarWidth = MIN(MAX(_sidebarItem.minimumThickness, preferredSidebarWidth), maxSidebarWidth);
  return MAX(0, sidebarWidth);
}

- (CGFloat)preferredListWidthForBounds:(CGRect)bounds sidebarExtent:(CGFloat)sidebarExtent
{
  if (!_hasList) {
    return 0;
  }
  CGFloat dividerThickness = _splitViewController.splitView.dividerThickness;
  CGFloat maxListWidth = bounds.size.width - sidebarExtent - _contentItem.minimumThickness - dividerThickness - [self inspectorReserveWidth];
  CGFloat preferredListWidth = _listWidth > 0 ? _listWidth : _listMinWidth;
  return MAX(0, MIN(MAX(_listItem.minimumThickness, preferredListWidth), maxListWidth));
}

/// Pushes the effective collapsed state to AppKit. Only updateProps and recycling call this: layout passes must
/// adopt the native state instead, or a stale prop would re-expand a sidebar AppKit just collapsed.
- (void)updateSidebarCollapsed
{
  if (_sidebarItem.collapsed != _sidebarCollapsed) {
    _sidebarItem.collapsed = _sidebarCollapsed;
  }
}

/// Adopts a collapse or expand AppKit performed itself and tells React. Idempotent, so every layout and resize
/// notification can call it: AppKit posts NSSplitViewDidResizeSubviewsNotification as soon as the sidebar item's
/// state flips and then once per animation step, and only the first call sees a difference.
- (void)adoptNativeSidebarCollapsed
{
  BOOL collapsed = _sidebarItem.collapsed;
  if (collapsed == _sidebarCollapsed) {
    return;
  }
  _sidebarCollapsed = collapsed;
  const auto eventEmitter = std::static_pointer_cast<const SidebarSplitViewEventEmitter>(_eventEmitter);
  if (eventEmitter) {
    eventEmitter->onSidebarCollapsedChange(SidebarSplitViewEventEmitter::OnSidebarCollapsedChange{
      .collapsed = static_cast<bool>(collapsed),
    });
  }
}

/// A collapsed item keeps its container at the width it had (the container is only hidden), so the item, not the
/// container, says whether the sidebar pane is open.
- (CGRect)sidebarPaneBounds
{
  CGRect bounds = _sidebarContainer.bounds;
  if (_sidebarItem.collapsed) {
    bounds.size.width = 0;
  }
  return bounds;
}

- (void)applyAppearance
{
  NSAppearance *appearance = RNSidebarSplitViewAppearanceForName(_appearanceName);
  self.appearance = appearance;
  _splitViewController.view.appearance = appearance;
  _splitViewController.splitView.appearance = appearance;
  _sidebarContainer.appearance = appearance;
  _contentContainer.appearance = appearance;
  _listContainer.appearance = appearance;
  [_splitViewController.view setNeedsDisplay:YES];
  [_splitViewController.splitView setNeedsDisplay:YES];
  [_sidebarContainer setNeedsDisplay:YES];
  [_contentContainer setNeedsDisplay:YES];
}

- (void)removeContentTitlebarMaterial
{
  [_contentTitlebarMaterialView removeFromSuperview];
  _contentTitlebarMaterialView = nil;
}

- (void)removeSidebarTitlebarMaterial
{
  [_sidebarTitlebarMaterialView removeFromSuperview];
  _sidebarTitlebarMaterialView = nil;
  if (@available(macOS 26.1, *)) {
    if (_sidebarScrollEdgeAccessory) {
      NSUInteger index = [_sidebarItem.topAlignedAccessoryViewControllers indexOfObject:_sidebarScrollEdgeAccessory];
      if (index != NSNotFound) {
        [_sidebarItem removeTopAlignedAccessoryViewControllerAtIndex:index];
      }
      _sidebarScrollEdgeAccessory = nil;
      _sidebarScrollEdgeHeight = nil;
    }
  }
}

- (void)layoutSidebarTitlebarMaterialWithHeight:(CGFloat)titlebarHeight
{
  NSRect splitFrameInSidebar = [_splitViewController.view convertRect:_splitViewController.view.bounds
                                                               toView:_sidebarContainer];
  if (titlebarHeight <= 0 || NSWidth(splitFrameInSidebar) <= 0) {
    [self removeSidebarTitlebarMaterial];
    return;
  }

  if (@available(macOS 26.1, *)) {
    // AppKit already accounts for the window titlebar above the accessory.
    // Only register any additional header height, not a second full titlebar.
    CGFloat nativeTitlebarHeight = MAX(0, NSHeight(self.window.frame) - NSHeight(self.window.contentLayoutRect));
    CGFloat accessoryHeight = MAX(0, titlebarHeight - nativeTitlebarHeight);
    if (!_sidebarScrollEdgeAccessory) {
      _sidebarScrollEdgeAccessory = [NSSplitViewItemAccessoryViewController new];
      _sidebarScrollEdgeAccessory.automaticallyAppliesContentInsets = NO;
      _sidebarScrollEdgeAccessory.preferredScrollEdgeEffectStyle = NSScrollEdgeEffectStyle.softStyle;
      // Register the existing header region with NSScrollView's native edge
      // effect. React retains ownership of its existing content inset.
      NSView *accessoryView = [RNSidebarSplitViewTitlebarMaterialContainerView new];
      _sidebarScrollEdgeAccessory.view = accessoryView;
      _sidebarScrollEdgeHeight = [accessoryView.heightAnchor constraintEqualToConstant:accessoryHeight];
      _sidebarScrollEdgeHeight.active = YES;
      [_sidebarItem addTopAlignedAccessoryViewController:_sidebarScrollEdgeAccessory];
    }
    _sidebarScrollEdgeHeight.constant = accessoryHeight;
    return;
  }

  CGFloat materialHeight = MIN(titlebarHeight + 10, NSHeight(splitFrameInSidebar));
  CGFloat materialY = _sidebarContainer.isFlipped
    ? NSMinY(splitFrameInSidebar)
    : NSMaxY(splitFrameInSidebar) - materialHeight;
  NSRect materialFrame = NSMakeRect(
    NSMinX(splitFrameInSidebar),
    materialY,
    NSWidth(splitFrameInSidebar),
    materialHeight);

  if (!_sidebarTitlebarMaterialView) {
    _sidebarTitlebarMaterialView = RNSidebarSplitViewCreateBackgroundBlurView(materialFrame, 2);
    RNSidebarSplitViewApplySoftBottomEdgeMask(_sidebarTitlebarMaterialView);
    RNSidebarSplitViewApplyColorOverlay(
      _sidebarTitlebarMaterialView,
      RNSidebarSplitViewColorFromHexString(_sidebarTitlebarOverlayColorValue),
      _sidebarTitlebarOverlayOpacity);
  } else {
    _sidebarTitlebarMaterialView.frame = materialFrame;
  }

  if (_sidebarTitlebarMaterialView.superview != _sidebarContainer) {
    [_sidebarTitlebarMaterialView removeFromSuperview];
  }
  [_sidebarContainer addSubview:_sidebarTitlebarMaterialView
                     positioned:NSWindowAbove
                     relativeTo:_sidebarHost];
}

- (void)layoutContentGlass
{
  if (!_contentGlassView) {
    return;
  }
  NSSplitView *split = _splitViewController.splitView;
  // AppKit clips at both the pane and its item wrapper, before the divider.
  for (NSView *view = _contentContainer; view && view != split; view = view.superview) {
    if (view.clipsToBounds) {
      [_contentGlassUnclippedViews addObject:view];
      view.clipsToBounds = NO;
    }
  }
  NSRect frame = _contentContainer.bounds;
  NSRect splitBounds = [_contentContainer convertRect:split.bounds fromView:split];
  // The divider is outside the pane. Extend to its leading edge, capped by the split's bounds when collapsed.
  if (split.userInterfaceLayoutDirection == NSUserInterfaceLayoutDirectionRightToLeft) {
    frame.size.width += MIN(split.dividerThickness, MAX(0, NSMaxX(splitBounds) - NSMaxX(frame)));
  } else {
    CGFloat overlap = MIN(split.dividerThickness, MAX(0, NSMinX(frame) - NSMinX(splitBounds)));
    frame.origin.x -= overlap;
    frame.size.width += overlap;
  }
  if (_contentGlassUnderSidebar) {
    frame.origin.x = NSMinX(splitBounds);
    frame.size.width = NSWidth(splitBounds);
  }
  _contentGlassView.frame = frame;
}

// AppKit wraps a sidebar-behavior item in its own glass, which brightens toward the divider.
- (void)replaceSidebarItemWithPlain:(BOOL)plain allowsWindowCollapse:(BOOL)allowsWindowCollapse
{
  NSSplitViewItem *item = plain
    ? [NSSplitViewItem splitViewItemWithViewController:_sidebarViewController]
    : [NSSplitViewItem sidebarWithViewController:_sidebarViewController];
  item.canCollapse = YES;
  if (allowsWindowCollapse) {
    [self removeSidebarTitlebarMaterial];
    item.canCollapseFromWindowResize = YES;
    _needsPreferredDividerPositions = YES;
  }
  item.collapsed = _sidebarItem.collapsed;
  if (@available(macOS 11.0, *)) {
    item.allowsFullHeightLayout = YES;
  }
  [_splitViewController removeSplitViewItem:_sidebarItem];
  [_splitViewController insertSplitViewItem:item atIndex:0];
  _sidebarItem = item;
  [self updateSplitItemSizing];
}

- (void)setContentGlassTint:(NSColor *)tint
{
  if (_contentGlassTint == tint || [_contentGlassTint isEqual:tint]) {
    return;
  }
  _contentGlassTint = tint;
  [_contentGlassView removeFromSuperview];
  _contentGlassView = nil;
  if (tint) {
    if (!_contentGlassUnclippedViews) {
      _contentGlassUnclippedViews = [NSHashTable weakObjectsHashTable];
    }
    NSRect frame = _contentContainer.bounds;
    if (@available(macOS 26.0, *)) {
      _contentGlassView = RNSidebarSplitViewCreateGlassMaterialView(frame, tint, tint.alphaComponent, YES);
    } else {
      _contentGlassView = RNSidebarSplitViewCreateMaterialContainer(frame, nil, tint, tint.alphaComponent);
    }
    [_contentContainer addSubview:_contentGlassView positioned:NSWindowBelow relativeTo:_contentHost];
    [self layoutContentGlass];
  } else {
    for (NSView *view in _contentGlassUnclippedViews) {
      view.clipsToBounds = YES;
    }
    _contentGlassUnclippedViews = nil;
  }
}

- (void)setSharedGlassTint:(NSColor *)tint
{
  if (_sharedGlassTint == tint || [_sharedGlassTint isEqual:tint]) {
    return;
  }
  _sharedGlassTint = tint;
  [_sharedGlassView removeFromSuperview];
  _sharedGlassView = nil;
  if (tint) {
    NSRect frame = _splitViewController.view.frame;
    if (@available(macOS 26.0, *)) {
      _sharedGlassView = RNSidebarSplitViewCreateGlassMaterialView(frame, tint, tint.alphaComponent, YES);
    } else {
      _sharedGlassView = RNSidebarSplitViewCreateMaterialContainer(frame, nil, tint, tint.alphaComponent);
    }
    [self addSubview:_sharedGlassView positioned:NSWindowBelow relativeTo:_splitViewController.view];
  }
}

- (void)layoutContentTitlebarMaterial
{
  if (_contentTitlebarHeight <= 0 ||
      _contentTitlebarMaterialName.length == 0 ||
      [_contentTitlebarMaterialName isEqualToString:@"none"] ||
      !_contentContainer.superview) {
    [self removeContentTitlebarMaterial];
    [self removeSidebarTitlebarMaterial];
    return;
  }

  NSRect splitFrameInContent = [_splitViewController.view convertRect:_splitViewController.view.bounds toView:_contentContainer];
  CGFloat materialHeight = MIN(_contentTitlebarHeight, NSHeight(splitFrameInContent));
  if (materialHeight <= 0 || NSWidth(splitFrameInContent) <= 0) {
    [self removeContentTitlebarMaterial];
    [self removeSidebarTitlebarMaterial];
    return;
  }

  CGFloat materialY = _contentContainer.isFlipped
    ? NSMinY(splitFrameInContent)
    : NSMaxY(splitFrameInContent) - materialHeight;
  NSRect materialFrame = NSMakeRect(NSMinX(splitFrameInContent), materialY, NSWidth(splitFrameInContent), materialHeight);

  if (!_contentTitlebarMaterialView) {
    NSColor *overlayColor = RNSidebarSplitViewColorFromHexString(_contentTitlebarOverlayColorValue);
    CGFloat overlayOpacity = RNSidebarSplitViewClampedUnitValue(_contentTitlebarOverlayOpacity);
    _contentTitlebarMaterialView = RNSidebarSplitViewCreateTitlebarMaterialView(
      _contentTitlebarMaterialName,
      materialFrame,
      overlayColor,
      overlayOpacity);
  } else {
    _contentTitlebarMaterialView.frame = materialFrame;
  }

  if (_contentTitlebarMaterialView.superview != _contentContainer) {
    [_contentTitlebarMaterialView removeFromSuperview];
    [_contentContainer addSubview:_contentTitlebarMaterialView positioned:NSWindowAbove relativeTo:_contentHost];
  } else {
    [_contentContainer addSubview:_contentTitlebarMaterialView positioned:NSWindowAbove relativeTo:_contentHost];
  }

  [self layoutSidebarTitlebarMaterialWithHeight:materialHeight];

  _sidebarContainer.layer.zPosition = 10;
  _contentContainer.layer.zPosition = 0;
}

- (void)syncReactSubviewFrames
{
  CGRect sidebarBounds = [self sidebarPaneBounds];
  CGRect contentBounds = _contentContainer.bounds;

  [self syncReactSubview:_sidebarReactView
             nativeBounds:sidebarBounds
    previousLayoutMetrics:&_sidebarReactLayoutMetrics];
  [self syncReactSubview:_contentReactView
             nativeBounds:contentBounds
    previousLayoutMetrics:&_contentReactLayoutMetrics];
  [self syncReactSubview:_listReactView
             nativeBounds:_hasList ? _listContainer.bounds : CGRectZero
    previousLayoutMetrics:&_listReactLayoutMetrics];
  [self syncReactSubview:_inspectorReactView
             nativeBounds:[self inspectorPaneBounds]
    previousLayoutMetrics:&_inspectorReactLayoutMetrics];
}

- (CGPoint)splitViewOriginOfPane:(nullable NSView *)pane
{
  return pane.superview ? [pane convertRect:pane.bounds toView:self].origin : CGPointZero;
}

- (void)syncReactSubview:(nullable RCTUIView<RCTComponentViewProtocol> *)subview
            nativeBounds:(CGRect)nativeBounds
   previousLayoutMetrics:(LayoutMetrics *)previousLayoutMetrics
{
  if (!subview) {
    return;
  }

  NSView *host = subview.superview;
  CGPoint origin = [self splitViewOriginOfPane:host.superview];
  BOOL hidden = nativeBounds.size.width <= 0 || nativeBounds.size.height <= 0;
  CGRect frame = CGRectMake(origin.x, origin.y, nativeBounds.size.width, nativeBounds.size.height);
  LayoutMetrics nextLayoutMetrics = _currentLayoutMetrics;
  if (nextLayoutMetrics == EmptyLayoutMetrics) {
    nextLayoutMetrics = LayoutMetrics{};
  }
  nextLayoutMetrics.frame = facebook::react::Rect{
    facebook::react::Point{(Float)origin.x, (Float)origin.y},
    facebook::react::Size{(Float)nativeBounds.size.width, (Float)nativeBounds.size.height},
  };
  nextLayoutMetrics.contentInsets = {};
  nextLayoutMetrics.borderWidth = {};
  nextLayoutMetrics.overflowInset = {};

  // Fabric and AppKit both publish initial sizes. Avoid forcing the same layout
  // on a detached tree, but always synchronize again when it joins the window.
  if (!self.window && nextLayoutMetrics == *previousLayoutMetrics &&
      CGRectEqualToRect(host.frame, host.superview.bounds) && CGRectEqualToRect(subview.frame, frame) &&
      subview.hidden == hidden && subview.translatesAutoresizingMaskIntoConstraints &&
      subview.autoresizingMask == (NSViewWidthSizable | NSViewHeightSizable)) {
    [subview layoutSubtreeIfNeeded];
    return;
  }
  host.frame = host.superview.bounds;
  subview.hidden = hidden;
  subview.translatesAutoresizingMaskIntoConstraints = YES;
  subview.frame = frame;
  [subview updateLayoutMetrics:nextLayoutMetrics oldLayoutMetrics:*previousLayoutMetrics];
  [subview finalizeUpdates:RNComponentViewUpdateMaskLayoutMetrics];
  *previousLayoutMetrics = nextLayoutMetrics;
  subview.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
  [subview setNeedsLayout:YES];
  [subview layoutSubtreeIfNeeded];
}

- (void)emitSplitViewDidResizeWithSidebarWidth:(CGFloat)sidebarWidth
                                  contentWidth:(CGFloat)contentWidth
                                  sidebarHeight:(CGFloat)sidebarHeight
                                  contentHeight:(CGFloat)contentHeight
                                         height:(CGFloat)height
                                     listWidth:(CGFloat)listWidth
                                    layoutReady:(BOOL)layoutReady
{
  const auto eventEmitter = std::static_pointer_cast<const SidebarSplitViewEventEmitter>(_eventEmitter);
  if (!eventEmitter) {
    return;
  }

  if (contentWidth <= 0 || height <= 0) {
    return;
  }

  BOOL panesReady = layoutReady && [self hasPanes];
  // This also runs when an already-laid-out Fabric tree joins its window.
  // Keep it before metrics deduplication so the startup cover cannot linger.
  if (panesReady && self.window) [self publishMountIfReady];
  CGPoint sidebarOrigin = [self splitViewOriginOfPane:_sidebarContainer];
  CGPoint contentOrigin = [self splitViewOriginOfPane:_contentContainer];
  CGPoint listOrigin = _hasList ? [self splitViewOriginOfPane:_listContainer] : CGPointZero;
  CGFloat inspectorWidth = [self inspectorPaneBounds].size.width;
  CGPoint inspectorOrigin = inspectorWidth > 0 ? [self splitViewOriginOfPane:_inspectorContainer] : CGPointZero;
  if (fabs(sidebarWidth - _lastSidebarWidth) < 0.5 &&
      fabs(inspectorWidth - _lastInspectorWidth) < 0.5 &&
      CGPointEqualToPoint(inspectorOrigin, _lastInspectorOrigin) &&
      fabs(contentWidth - _lastContentWidth) < 0.5 &&
      fabs(listWidth - _lastListWidth) < 0.5 &&
      fabs(height - _lastHeight) < 0.5 &&
      CGPointEqualToPoint(sidebarOrigin, _lastSidebarOrigin) &&
      CGPointEqualToPoint(contentOrigin, _lastContentOrigin) &&
      CGPointEqualToPoint(listOrigin, _lastListOrigin) &&
      panesReady == _lastLayoutReady) {
    return;
  }

  _lastSidebarWidth = sidebarWidth;
  _lastContentWidth = contentWidth;
  _lastListWidth = listWidth;
  _lastHeight = height;
  _lastSidebarOrigin = sidebarOrigin;
  _lastContentOrigin = contentOrigin;
  _lastListOrigin = listOrigin;
  _lastInspectorWidth = inspectorWidth;
  _lastInspectorOrigin = inspectorOrigin;
  _lastLayoutReady = panesReady;

  eventEmitter->onSplitViewDidResize(SidebarSplitViewEventEmitter::OnSplitViewDidResize{
    .contentHeight = contentHeight,
    .contentWidth = contentWidth,
    .contentX = contentOrigin.x,
    .contentY = contentOrigin.y,
    .height = height,
    .inspectorHeight = inspectorWidth > 0 ? height : 0,
    .inspectorWidth = inspectorWidth,
    .inspectorX = inspectorOrigin.x,
    .inspectorY = inspectorOrigin.y,
    .isLayoutReady = static_cast<bool>(panesReady),
    .isVertical = true,
    .listHeight = listWidth > 0 ? height : 0,
    .listWidth = listWidth,
    .listX = listOrigin.x,
    .listY = listOrigin.y,
    .sidebarHeight = sidebarHeight,
    .sidebarWidth = sidebarWidth,
    .sidebarX = sidebarOrigin.x,
    .sidebarY = sidebarOrigin.y,
  });
}

// AppKit hosts each pane in its own item wrapper, so a frame in split-view coordinates is converted
// to the wrapper's. A pane outside the split (the list while it has no column) takes it as is.
- (void)setPane:(NSView *)pane splitViewFrame:(CGRect)frame
{
  pane.frame = pane.superview ? [_splitViewController.splitView convertRect:frame toView:pane.superview] : frame;
}

- (BOOL)applyEstimatedSplitViewLayoutForBounds:(CGRect)bounds layoutReady:(BOOL)layoutReady
{
  if (bounds.size.width <= 0 || bounds.size.height <= 0) {
    return NO;
  }

  CGFloat dividerThickness = _splitViewController.splitView.dividerThickness;
  CGFloat sidebarWidth = 0;
  if (!_sidebarCollapsed) {
    sidebarWidth = [self preferredSidebarWidthForBounds:bounds];
  }
  CGFloat listX = sidebarWidth > 0 ? sidebarWidth + dividerThickness : 0;
  CGFloat listWidth = [self preferredListWidthForBounds:bounds sidebarExtent:listX];
  CGFloat contentX = listWidth > 0 ? listX + listWidth + dividerThickness : listX;
  CGFloat inspectorWidth = [self preferredInspectorWidthForBounds:bounds sidebarExtent:listX];
  CGFloat contentWidth = MAX(0, bounds.size.width - contentX - (inspectorWidth > 0 ? inspectorWidth + dividerThickness : 0));
  if (contentWidth <= 0) {
    contentWidth = bounds.size.width;
    contentX = 0;
    listWidth = 0;
    inspectorWidth = 0;
  }
  CGFloat inspectorX = bounds.size.width - inspectorWidth;

  // The offsets above run from the leading edge, as AppKit's split view lays out panes.
  CGFloat sidebarX = 0;
  if (_splitViewController.splitView.userInterfaceLayoutDirection == NSUserInterfaceLayoutDirectionRightToLeft) {
    sidebarX = bounds.size.width - sidebarWidth;
    listX = bounds.size.width - listX - listWidth;
    contentX = bounds.size.width - contentX - contentWidth;
    inspectorX = 0;
  }
  _splitViewController.view.frame = bounds;
  _sharedGlassView.frame = bounds;
  _splitViewController.splitView.frame = bounds;
  [self setPane:_sidebarContainer splitViewFrame:CGRectMake(sidebarX, 0, sidebarWidth, bounds.size.height)];
  [self setPane:_listContainer splitViewFrame:CGRectMake(listX, 0, listWidth, bounds.size.height)];
  [self setPane:_contentContainer splitViewFrame:CGRectMake(contentX, 0, contentWidth, bounds.size.height)];
  if (_hasInspector) {
    [self setPane:_inspectorContainer splitViewFrame:CGRectMake(inspectorX, 0, inspectorWidth, bounds.size.height)];
  }

  CGRect sidebarBounds = CGRectMake(0, 0, sidebarWidth, bounds.size.height);
  CGRect contentBounds = CGRectMake(0, 0, contentWidth, bounds.size.height);
  [self syncReactSubview:_sidebarReactView
           nativeBounds:sidebarBounds
  previousLayoutMetrics:&_sidebarReactLayoutMetrics];
  [self syncReactSubview:_contentReactView
           nativeBounds:contentBounds
  previousLayoutMetrics:&_contentReactLayoutMetrics];
  [self syncReactSubview:_listReactView
           nativeBounds:CGRectMake(0, 0, listWidth, bounds.size.height)
  previousLayoutMetrics:&_listReactLayoutMetrics];
  [self syncReactSubview:_inspectorReactView
           nativeBounds:CGRectMake(0, 0, inspectorWidth, bounds.size.height)
  previousLayoutMetrics:&_inspectorReactLayoutMetrics];
  [self layoutContentTitlebarMaterial];
  if (!_layingOutSplitView) {
    [self emitSplitViewDidResizeWithSidebarWidth:sidebarWidth
                                    contentWidth:contentWidth
                                   sidebarHeight:bounds.size.height
                                   contentHeight:bounds.size.height
                                          height:bounds.size.height
                                       listWidth:listWidth
                                     layoutReady:layoutReady];
  }

  return YES;
}

- (void)publishSplitViewLayoutAllowEstimatedReady:(BOOL)allowEstimatedReady
{
  [self adoptNativeSidebarCollapsed];
  [self adoptNativeInspectorCollapsed];
  CGFloat sidebarWidth = [self sidebarPaneBounds].size.width;
  CGFloat contentWidth = _contentContainer.bounds.size.width;
  CGFloat contentX = [self splitViewOriginOfPane:_contentContainer].x;
  CGFloat sidebarHeight = _sidebarContainer.bounds.size.height;
  CGFloat contentHeight = _contentContainer.bounds.size.height;
  CGFloat listWidth = _hasList ? _listContainer.bounds.size.width : 0;
  CGFloat height = MAX(sidebarHeight, contentHeight);
  CGRect bounds = [self currentLayoutBounds];

  if (contentWidth <= 0 || height <= 0 || (_hasList && listWidth <= 0)) {
    [self applyEstimatedSplitViewLayoutForBounds:bounds layoutReady:allowEstimatedReady];
    return;
  }
  // AppKit may publish an animation target origin before its size catches up. Keep its owned frames;
  // estimating here would overwrite dragged widths and interrupt the native transition.
  if (contentX < -0.5 ||
      contentX + contentWidth > bounds.size.width + 0.5 ||
      fabs(_contentContainer.bounds.size.height - bounds.size.height) >= 0.5) {
    if (!allowEstimatedReady) {
      // Expansion may send only this target-frame notification; request a layout to publish settled metrics.
      [self setNeedsLayout:YES];
    }
    return;
  }

  [self syncReactSubviewFrames];
  [self layoutContentTitlebarMaterial];
  [self emitSplitViewDidResizeWithSidebarWidth:sidebarWidth
                                  contentWidth:contentWidth
                                 sidebarHeight:sidebarHeight
                                 contentHeight:contentHeight
                                        height:height
                                     listWidth:listWidth
                                   layoutReady:YES];
}

- (CGRect)currentLayoutBounds
{
  CGRect bounds = self.bounds;
  if ((bounds.size.width <= 0 || bounds.size.height <= 0) && _currentLayoutMetrics != EmptyLayoutMetrics) {
    bounds = CGRectMake(
      0,
      0,
      _currentLayoutMetrics.frame.size.width,
      _currentLayoutMetrics.frame.size.height);
  }
  return bounds;
}

/// Seeds dividers from the preferred widths. Runs only until it succeeds once (and again when those props
/// change), so a later layout pass never snaps a divider the user dragged back to its preferred position.
- (void)applyDividerPositionForBounds:(CGRect)bounds
{
  if (!_needsPreferredDividerPositions || bounds.size.width <= 0 || _splitViewController.splitView.subviews.count < 2) {
    return;
  }
  CGFloat dividerThickness = _splitViewController.splitView.dividerThickness;
  CGFloat sidebarExtent = 0;
  if (!_sidebarCollapsed) {
    CGFloat sidebarWidth = [self preferredSidebarWidthForBounds:bounds];
    if (sidebarWidth <= 0) {
      return;
    }
    [_splitViewController.splitView setPosition:sidebarWidth ofDividerAtIndex:0];
    sidebarExtent = sidebarWidth + dividerThickness;
  }
  if (_hasList) {
    if (_splitViewController.splitView.subviews.count < 3) {
      return;
    }
    CGFloat listWidth = [self preferredListWidthForBounds:bounds sidebarExtent:sidebarExtent];
    if (listWidth <= 0) {
      return;
    }
    [_splitViewController.splitView setPosition:sidebarExtent + listWidth ofDividerAtIndex:1];
  }
  CGFloat inspectorWidth = [self preferredInspectorWidthForBounds:bounds sidebarExtent:sidebarExtent];
  if (inspectorWidth > 0) {
    // The split view can hold views besides the items' (title-bar materials), so dividers are counted from the items.
    NSInteger divider = (NSInteger)_splitViewController.splitViewItems.count - 2;
    [_splitViewController.splitView setPosition:bounds.size.width - inspectorWidth - dividerThickness ofDividerAtIndex:divider];
  }
  // A small startup frame can clamp a preference. Retry on later layouts until it fits,
  // unless a real divider drag takes ownership in splitViewDidResize.
  CGFloat desiredSidebarWidth = MAX(_sidebarItem.minimumThickness, _sidebarWidth > 0 ? _sidebarWidth : _sidebarMinWidth);
  CGFloat desiredListWidth = MAX(_listItem.minimumThickness, _listWidth > 0 ? _listWidth : _listMinWidth);
  _needsPreferredDividerPositions =
    (!_sidebarCollapsed && [self preferredSidebarWidthForBounds:bounds] < desiredSidebarWidth - 0.5) ||
    (_hasList && [self preferredListWidthForBounds:bounds sidebarExtent:sidebarExtent] < desiredListWidth - 0.5) ||
    (inspectorWidth > 0 && inspectorWidth < MAX(_inspectorItem.minimumThickness, _inspectorWidth > 0 ? _inspectorWidth : _inspectorMinWidth) - 0.5);
}

- (void)splitViewDidResize
{
  [self layoutContentGlass];
  if (_layingOutSplitView) {
    return;
  }
  if (((RNSidebarSplitViewNativeSplitView *)_splitViewController.splitView).trackingDivider) {
    _needsPreferredDividerPositions = NO;
  }
  [self publishSplitViewLayoutAllowEstimatedReady:NO];
}

// Each item view lays its pane out by its own direction, not the split view's. macOS 26 floats the sidebar
// pane in glass inset from the item's outer edge, and places it from the item's direction when the item
// moves into a window, so a split already in one is re-hosted to place it again.
- (void)updateItemLayoutDirection
{
  NSUserInterfaceLayoutDirection direction = _splitViewController.splitView.userInterfaceLayoutDirection;
  BOOL changed = NO;
  for (NSView *item in _splitViewController.splitView.arrangedSubviews) {
    if (item.userInterfaceLayoutDirection != direction) {
      item.userInterfaceLayoutDirection = direction;
      item.needsLayout = YES;
      changed = YES;
    }
  }
  if (changed && self.window) {
    [_splitViewController.view removeFromSuperview];
    [self addSubview:_splitViewController.view];
  }
}

- (void)layoutSplitView
{
  if (_layingOutSplitView) {
    return;
  }
  _layingOutSplitView = YES;
  CGRect bounds = [self currentLayoutBounds];
  _splitViewController.view.frame = bounds;
  _sharedGlassView.frame = bounds;
  _splitViewController.splitView.frame = bounds;
  [self updateSplitItemSizing];
  [self updateListItem];
  [self updateInspectorItem];
  [self updateItemLayoutDirection];
  [self adoptNativeSidebarCollapsed];
  [self adoptNativeInspectorCollapsed];
  if (_contentContainer.bounds.size.width <= 0 ||
      _contentContainer.bounds.size.height <= 0 ||
      fabs(_contentContainer.bounds.size.height - bounds.size.height) >= 0.5) {
    [self applyEstimatedSplitViewLayoutForBounds:bounds layoutReady:NO];
  }
  [self applyDividerPositionForBounds:bounds];
  [_splitViewController.view layoutSubtreeIfNeeded];
  [self layoutContentGlass];
  [self layoutContentTitlebarMaterial];
  _layingOutSplitView = NO;
  [self publishSplitViewLayoutAllowEstimatedReady:YES];
}

- (void)invalidatePublishedLayout
{
  _lastSidebarWidth = -1;
  _lastContentWidth = -1;
  _lastListWidth = -1;
  _lastInspectorWidth = -1;
  _lastHeight = -1;
  _lastLayoutReady = NO;
}

- (void)updateEventEmitter:(const EventEmitter::Shared &)eventEmitter
{
  [super updateEventEmitter:eventEmitter];

  dispatch_async(dispatch_get_main_queue(), ^{
    [self publishSplitViewLayoutAllowEstimatedReady:NO];
  });
}
#endif

#if TARGET_OS_OSX
// Fabric recycles React subviews for any component, so undo the native state
// syncReactSubview set outside their layout metrics.
static void detachReactSubview(RCTUIView<RCTComponentViewProtocol> *_Nullable subview)
{
  subview.hidden = NO;
  subview.autoresizingMask = NSViewNotSizable;
  [subview removeFromSuperview];
}
#endif

- (void)mountChildComponentView:(RCTUIView<RCTComponentViewProtocol> *)childComponentView
                          index:(NSInteger)index
{
#if TARGET_OS_OSX
  if (index == 0) {
    detachReactSubview(_sidebarReactView);
    _sidebarReactView = childComponentView;
    _sidebarReactLayoutMetrics = EmptyLayoutMetrics;
    childComponentView.hidden = YES;
    [_sidebarHost addSubview:childComponentView];
    if (_sidebarContainer.bounds.size.width <= 0 || _sidebarContainer.bounds.size.height <= 0) {
      [self applyEstimatedSplitViewLayoutForBounds:[self currentLayoutBounds] layoutReady:NO];
    } else {
      [self syncReactSubview:_sidebarReactView
                 nativeBounds:[self sidebarPaneBounds]
        previousLayoutMetrics:&_sidebarReactLayoutMetrics];
    }
    dispatch_async(dispatch_get_main_queue(), ^{
      [self publishSplitViewLayoutAllowEstimatedReady:NO];
    });
    return;
  }

  if (index == 1) {
    detachReactSubview(_contentReactView);
    _contentReactView = childComponentView;
    _contentReactLayoutMetrics = EmptyLayoutMetrics;
    childComponentView.hidden = YES;
    [_contentHost addSubview:childComponentView];
    if (_contentContainer.bounds.size.width <= 0 || _contentContainer.bounds.size.height <= 0) {
      [self applyEstimatedSplitViewLayoutForBounds:[self currentLayoutBounds] layoutReady:NO];
    } else {
      [self syncReactSubview:_contentReactView
                 nativeBounds:_contentContainer.bounds
        previousLayoutMetrics:&_contentReactLayoutMetrics];
    }
    dispatch_async(dispatch_get_main_queue(), ^{
      [self publishSplitViewLayoutAllowEstimatedReady:NO];
    });
    return;
  }

  // React renders the inspector pane last: after the list when there is one.
  if (index == 3 || (index == 2 && !_hasList && _hasInspector)) {
    detachReactSubview(_inspectorReactView);
    _inspectorReactView = childComponentView;
    _inspectorReactLayoutMetrics = EmptyLayoutMetrics;
    childComponentView.hidden = YES;
    [_inspectorHost addSubview:childComponentView];
    [self syncReactSubview:_inspectorReactView
               nativeBounds:[self inspectorPaneBounds]
      previousLayoutMetrics:&_inspectorReactLayoutMetrics];
    dispatch_async(dispatch_get_main_queue(), ^{
      [self publishSplitViewLayoutAllowEstimatedReady:NO];
    });
    return;
  }

  if (index == 2) {
    detachReactSubview(_listReactView);
    _listReactView = childComponentView;
    _listReactLayoutMetrics = EmptyLayoutMetrics;
    childComponentView.hidden = YES;
    [_listHost addSubview:childComponentView];
    [self syncReactSubview:_listReactView
               nativeBounds:_hasList ? _listContainer.bounds : CGRectZero
      previousLayoutMetrics:&_listReactLayoutMetrics];
    dispatch_async(dispatch_get_main_queue(), ^{
      [self publishSplitViewLayoutAllowEstimatedReady:NO];
    });
    return;
  }
#else
  if (index == 0) {
    [_sidebarContainer addSubview:childComponentView];
    return;
  }

  if (index == 1 || index == 2 || index == 3) {
    [_contentContainer addSubview:childComponentView];
    return;
  }
#endif

  [super mountChildComponentView:childComponentView index:index];
}

- (void)unmountChildComponentView:(RCTUIView<RCTComponentViewProtocol> *)childComponentView
                            index:(NSInteger)index
{
#if TARGET_OS_OSX
  if (childComponentView == _sidebarReactView) {
    _sidebarReactView = nil;
    _sidebarReactLayoutMetrics = EmptyLayoutMetrics;
    detachReactSubview(childComponentView);
    return;
  }

  if (childComponentView == _contentReactView) {
    _contentReactView = nil;
    _contentReactLayoutMetrics = EmptyLayoutMetrics;
    detachReactSubview(childComponentView);
    return;
  }

  if (childComponentView == _listReactView) {
    _listReactView = nil;
    _listReactLayoutMetrics = EmptyLayoutMetrics;
    detachReactSubview(childComponentView);
    return;
  }

  if (childComponentView == _inspectorReactView) {
    _inspectorReactView = nil;
    _inspectorReactLayoutMetrics = EmptyLayoutMetrics;
    detachReactSubview(childComponentView);
    return;
  }
#else
  if (index == 0 || index == 1 || index == 2 || index == 3) {
    [childComponentView removeFromSuperview];
    return;
  }
#endif

  [super unmountChildComponentView:childComponentView index:index];
}

- (BOOL)hasPanes
{
  return _sidebarReactView && _contentReactView && (!_hasList || _listReactView) && (!_hasInspector || _inspectorReactView);
}

- (void)publishMountIfReady
{
  if (_startupPending || _didPublishMount) return;
  _didPublishMount = YES;
  [[NSNotificationCenter defaultCenter] postNotificationName:@"LegendSidebarSplitViewDidMount" object:self];
}

- (void)updateProps:(Props::Shared const &)props oldProps:(Props::Shared const &)oldProps
{
  [super updateProps:props oldProps:oldProps];

#if TARGET_OS_OSX
  const auto &next = *std::static_pointer_cast<const SidebarSplitViewProps>(props);
  if (_startupPending != next.startupPending || !oldProps) {
    _startupPending = next.startupPending;
    // A waiting startup shell holds the tree outside its window until this posts. AppKit lays out
    // the panes only in a window, so there the estimated layout the panes mounted with is enough.
    if (!_startupPending && !self.window && [self hasPanes]) {
      // Content ready at the first mount: the shell finds this view under its root only after this transaction.
      if (oldProps) [self publishMountIfReady]; else dispatch_async(dispatch_get_main_queue(), ^{ [self publishMountIfReady]; });
    }
  }
  if (_splitViewPropsScheduled) return;
  BOOL widthChanged = oldProps && self.window && (fabs(_sidebarWidth - next.sidebarWidth) >= 0.5
    || fabs(_listWidth - next.listWidth) >= 0.5 || fabs(_inspectorWidth - next.inspectorWidth) >= 0.5);
  RNSidebarSplitViewNativeSplitView *split = (RNSidebarSplitViewNativeSplitView *)_splitViewController.splitView;
  // Moving a divider installs AppKit constraints. Wait for Fabric's mount and any mouse tracking to finish.
  if (widthChanged || split.trackingDivider || [NSRunLoop.currentRunLoop.currentMode isEqualToString:NSEventTrackingRunLoopMode]) {
    _splitViewPropsScheduled = YES;
    __weak RNSidebarSplitViewComponent *weakSelf = self;
    RNSparkScheduleSplitViewUpdate(^{ [weakSelf flushSplitViewProps]; });
    return;
  }
  [self applySplitViewProps];
#endif
}

#if TARGET_OS_OSX
- (void)applyDividerColor:(NSColor *)light dark:(NSColor *)dark
{
  NSColor *color = light && dark ? [NSColor colorWithName:nil dynamicProvider:^NSColor *(NSAppearance *appearance) {
    return [appearance bestMatchFromAppearancesWithNames:@[ NSAppearanceNameAqua, NSAppearanceNameDarkAqua ]] == NSAppearanceNameDarkAqua ? dark : light;
  }] : light;
  RNSidebarSplitViewNativeSplitView *split = (RNSidebarSplitViewNativeSplitView *)_splitViewController.splitView;
  split.customDividerColor = color;
  split.needsDisplay = YES;
  for (RNSidebarSplitViewPaneView *pane in @[ _contentContainer, _listContainer, _inspectorContainer ]) {
    pane.fillColor = color;
    pane.needsDisplay = YES;
  }
}

- (void)flushSplitViewProps
{
  if (_splitViewPropsScheduled) [self applySplitViewProps];
}

- (void)applySplitViewProps
{
  _splitViewPropsScheduled = NO;
  const auto &newProps = *std::static_pointer_cast<SidebarSplitViewProps const>(_props);
  // Collapse and accessory mutations can synchronously resize AppKit before list membership and sizing settle.
  // Publish only after this prop transaction has completed, preserving any enclosing layout's guard.
  BOOL wasLayingOutSplitView = _layingOutSplitView;
  _layingOutSplitView = YES;
  NSString *nextAppearanceName = [NSString stringWithUTF8String:newProps.appearance.c_str()];
  if (nextAppearanceName.length == 0) {
    nextAppearanceName = @"system";
  }
  // A changed prop is the last writer and wins over a native toggle React has not heard about yet (no event is
  // sent for it: the app just set a newer value). An unchanged prop never overrides the native state.
  BOOL collapsedPropChanged = _sidebarCollapsedProp != newProps.sidebarCollapsed;
  if (!collapsedPropChanged) {
    [self adoptNativeSidebarCollapsed];
  }
  // Echoing an adopted native state acknowledges it; it must not reseed user-dragged dividers.
  BOOL effectiveCollapsedChanged = collapsedPropChanged && _sidebarCollapsed != newProps.sidebarCollapsed;
  BOOL inspectorCollapsedPropChanged = _inspectorCollapsedProp != newProps.inspectorCollapsed;
  if (!inspectorCollapsedPropChanged) {
    [self adoptNativeInspectorCollapsed];
  }
  BOOL effectiveInspectorCollapsedChanged = inspectorCollapsedPropChanged && _inspectorCollapsed != newProps.inspectorCollapsed;
  BOOL preferredWidthsChanged =
    RNSidebarSplitViewWidthChanged(_inspectorWidth, newProps.inspectorWidth, [self inspectorPaneBounds].size.width) ||
    _hasInspector != newProps.hasInspector ||
    effectiveInspectorCollapsedChanged ||
    RNSidebarSplitViewWidthChanged(_sidebarWidth, newProps.sidebarWidth, [self sidebarPaneBounds].size.width) ||
    RNSidebarSplitViewWidthChanged(_listWidth, newProps.listWidth, _hasList ? _listContainer.bounds.size.width : 0) ||
    _hasList != newProps.hasList ||
    effectiveCollapsedChanged;
  BOOL shouldRelayout =
    preferredWidthsChanged ||
    fabs(_sidebarMinWidth - newProps.sidebarMinWidth) >= 0.5 ||
    fabs(_contentMinWidth - newProps.contentMinWidth) >= 0.5 ||
    fabs(_listMinWidth - newProps.listMinWidth) >= 0.5 ||
    fabs(_inspectorMinWidth - newProps.inspectorMinWidth) >= 0.5 ||
    fabs(_contentTitlebarHeight - newProps.contentTitlebarHeight) >= 0.5;
  NSString *nextContentTitlebarMaterialName = [NSString stringWithUTF8String:newProps.contentTitlebarMaterial.c_str()];
  if (nextContentTitlebarMaterialName.length == 0) {
    nextContentTitlebarMaterialName = @"none";
  }
  NSString *nextContentTitlebarOverlayColorValue = [NSString stringWithUTF8String:newProps.contentTitlebarOverlayColor.c_str()];
  if (nextContentTitlebarOverlayColorValue.length == 0) {
    nextContentTitlebarOverlayColorValue = nil;
  }
  CGFloat nextContentTitlebarOverlayOpacity = RNSidebarSplitViewClampedUnitValue(newProps.contentTitlebarOverlayOpacity);
  NSString *nextSidebarTitlebarOverlayColorValue = [NSString stringWithUTF8String:newProps.sidebarTitlebarOverlayColor.c_str()];
  if (nextSidebarTitlebarOverlayColorValue.length == 0) {
    nextSidebarTitlebarOverlayColorValue = nil;
  }
  CGFloat nextSidebarTitlebarOverlayOpacity = RNSidebarSplitViewClampedUnitValue(newProps.sidebarTitlebarOverlayOpacity);
  BOOL shouldRecreateContentTitlebarMaterial =
    ![_contentTitlebarMaterialName isEqualToString:nextContentTitlebarMaterialName] ||
    !((_contentTitlebarOverlayColorValue == nextContentTitlebarOverlayColorValue) ||
      [_contentTitlebarOverlayColorValue isEqualToString:nextContentTitlebarOverlayColorValue]) ||
    fabs(_contentTitlebarOverlayOpacity - nextContentTitlebarOverlayOpacity) >= 0.001 ||
    fabs(_contentTitlebarHeight - newProps.contentTitlebarHeight) >= 0.5;
  BOOL shouldRecreateSidebarTitlebarMaterial =
    !((_sidebarTitlebarOverlayColorValue == nextSidebarTitlebarOverlayColorValue) ||
      [_sidebarTitlebarOverlayColorValue isEqualToString:nextSidebarTitlebarOverlayColorValue]) ||
    fabs(_sidebarTitlebarOverlayOpacity - nextSidebarTitlebarOverlayOpacity) >= 0.001 ||
    fabs(_contentTitlebarHeight - newProps.contentTitlebarHeight) >= 0.5;
  _sidebarMinWidth = newProps.sidebarMinWidth;
  _sidebarWidth = newProps.sidebarWidth;
  _contentMinWidth = newProps.contentMinWidth;
  _listMinWidth = newProps.listMinWidth;
  _listWidth = newProps.listWidth;
  _hasList = newProps.hasList;
  _inspectorMinWidth = newProps.inspectorMinWidth;
  _inspectorWidth = newProps.inspectorWidth;
  _hasInspector = newProps.hasInspector;
  // Fabric can mount the children before the first props arrive, so a third child taken for the list
  // is the inspector once the props say there is an inspector and no list.
  if (_hasInspector && !_hasList && _listReactView && !_inspectorReactView) {
    _inspectorReactView = _listReactView;
    _listReactView = nil;
    _listReactLayoutMetrics = EmptyLayoutMetrics;
    _inspectorReactLayoutMetrics = EmptyLayoutMetrics;
    _inspectorReactView.hidden = YES;
    [_inspectorHost addSubview:_inspectorReactView];
    shouldRelayout = YES;
  }
  _inspectorCollapsedProp = newProps.inspectorCollapsed;
  if (inspectorCollapsedPropChanged) {
    _inspectorCollapsed = newProps.inspectorCollapsed;
  }
  _sidebarCollapsedProp = newProps.sidebarCollapsed;
  if (collapsedPropChanged) {
    _sidebarCollapsed = newProps.sidebarCollapsed;
  }
  NSColor *sharedGlassColor = RNSidebarSplitViewColorFromHexString([NSString stringWithUTF8String:newProps.sharedGlassTintColor.c_str()]);
  BOOL wasPlainSidebar = _contentGlassUnderSidebar || _sharedGlassTint != nil;
  BOOL plainSidebar = newProps.contentGlassUnderSidebar || sharedGlassColor != nil;
  if (wasPlainSidebar != plainSidebar) {
    [self replaceSidebarItemWithPlain:plainSidebar allowsWindowCollapse:sharedGlassColor != nil || _sharedGlassTint != nil];
    shouldRelayout = YES;
  }
  if (_contentGlassUnderSidebar != newProps.contentGlassUnderSidebar) {
    _contentGlassUnderSidebar = newProps.contentGlassUnderSidebar;
    [_splitViewController setSharedGlassWindow:_contentGlassUnderSidebar ? self.window : nil];
  }
  // Apply the winning prop before accessory/list mutations can trigger resize observers. A prop can match the
  // adopted effective state while overriding a newer, unobserved native toggle; that still needs final metrics.
  shouldRelayout = shouldRelayout || _sidebarItem.collapsed != _sidebarCollapsed || _inspectorItem.collapsed != _inspectorCollapsed;
  [self updateSidebarCollapsed];
  [self updateInspectorCollapsed];
  if (preferredWidthsChanged) {
    _needsPreferredDividerPositions = YES;
  }
  _contentTitlebarHeight = newProps.contentTitlebarHeight;
  _contentTitlebarMaterialName = nextContentTitlebarMaterialName;
  _contentTitlebarOverlayColorValue = nextContentTitlebarOverlayColorValue;
  _contentTitlebarOverlayOpacity = nextContentTitlebarOverlayOpacity;
  _sidebarTitlebarOverlayColorValue = nextSidebarTitlebarOverlayColorValue;
  _sidebarTitlebarOverlayOpacity = nextSidebarTitlebarOverlayOpacity;
  NSString *nextDividerColorValue = [NSString stringWithFormat:@"%s %s", newProps.dividerColor.c_str(), newProps.dividerColorDark.c_str()];
  if (![_dividerColorValue isEqualToString:nextDividerColorValue]) {
    _dividerColorValue = nextDividerColorValue;
    [self applyDividerColor:RNSidebarSplitViewColorFromHexString([NSString stringWithUTF8String:newProps.dividerColor.c_str()])
                       dark:RNSidebarSplitViewColorFromHexString([NSString stringWithUTF8String:newProps.dividerColorDark.c_str()])];
  }
  if (shouldRecreateContentTitlebarMaterial) {
    [self removeContentTitlebarMaterial];
  }
  if (shouldRecreateSidebarTitlebarMaterial) {
    [self removeSidebarTitlebarMaterial];
  }
  if (![_appearanceName isEqualToString:nextAppearanceName]) {
    _appearanceName = nextAppearanceName;
    [self applyAppearance];
  }
  NSColor *contentGlassColor = RNSidebarSplitViewColorFromHexString([NSString stringWithUTF8String:newProps.contentGlassTintColor.c_str()]);
  CGFloat contentGlassOpacity = contentGlassColor.alphaComponent * RNSidebarSplitViewClampedUnitValue(newProps.contentGlassTintOpacity);
  [self setContentGlassTint:[contentGlassColor colorWithAlphaComponent:contentGlassOpacity]];
  CGFloat sharedGlassOpacity = sharedGlassColor.alphaComponent * RNSidebarSplitViewClampedUnitValue(newProps.sharedGlassTintOpacity);
  [self setSharedGlassTint:[sharedGlassColor colorWithAlphaComponent:sharedGlassOpacity]];
  _layingOutSplitView = wasLayingOutSplitView;
  if (shouldRelayout || shouldRecreateContentTitlebarMaterial || shouldRecreateSidebarTitlebarMaterial) {
    [self invalidatePublishedLayout];
    [self layoutSplitView];
  }
}
#endif

- (void)updateLayoutMetrics:(const LayoutMetrics &)layoutMetrics
           oldLayoutMetrics:(const LayoutMetrics &)oldLayoutMetrics
{
  [super updateLayoutMetrics:layoutMetrics oldLayoutMetrics:oldLayoutMetrics];

#if TARGET_OS_OSX
  _currentLayoutMetrics = layoutMetrics;
  NSUserInterfaceLayoutDirection direction = RNSparkLayoutDirection(layoutMetrics);
  if (_splitViewController.splitView.userInterfaceLayoutDirection != direction) {
    // AppKit mirrors the panes and keeps their widths; only their x positions change.
    _splitViewController.splitView.userInterfaceLayoutDirection = direction;
    [self invalidatePublishedLayout];
  }
  [self layoutSplitView];
#else
  CGFloat sidebarWidth = self.bounds.size.width * 0.26;
  _sidebarContainer.frame = CGRectMake(0, 0, sidebarWidth, self.bounds.size.height);
  _contentContainer.frame = CGRectMake(sidebarWidth, 0, self.bounds.size.width - sidebarWidth, self.bounds.size.height);
#endif
}

#if TARGET_OS_OSX
- (void)layout
{
  [super layout];

  [self layoutSplitView];
}

- (void)setFrameSize:(NSSize)newSize
{
  [super setFrameSize:newSize];

  [self layoutSplitView];
}

- (void)viewDidMoveToWindow
{
  [super viewDidMoveToWindow];

  if (_contentGlassUnderSidebar) {
    [_splitViewController setSharedGlassWindow:self.window];
  }
  if (self.window) {
    dispatch_async(dispatch_get_main_queue(), ^{
      if (self.window) {
        [self layoutSplitView];
      }
    });
  }
}
#endif

- (void)layoutSubviews
{
  [super layoutSubviews];

#if TARGET_OS_OSX
  [self layoutSplitView];
#else
  CGFloat sidebarWidth = self.bounds.size.width * 0.26;
  _sidebarContainer.frame = CGRectMake(0, 0, sidebarWidth, self.bounds.size.height);
  _contentContainer.frame = CGRectMake(sidebarWidth, 0, self.bounds.size.width - sidebarWidth, self.bounds.size.height);
#endif
}

- (void)prepareForRecycle
{
  [super prepareForRecycle];

#if TARGET_OS_OSX
  detachReactSubview(_sidebarReactView);
  detachReactSubview(_contentReactView);
  detachReactSubview(_listReactView);
  detachReactSubview(_inspectorReactView);
  _inspectorReactView = nil;
  _inspectorReactLayoutMetrics = EmptyLayoutMetrics;
  _inspectorMinWidth = 220;
  _inspectorWidth = 0;
  _hasInspector = NO;
  _inspectorCollapsed = NO;
  _inspectorCollapsedProp = NO;
  _lastInspectorWidth = -1;
  _sidebarReactView = nil;
  _contentReactView = nil;
  _listReactView = nil;
  _currentLayoutMetrics = EmptyLayoutMetrics;
  _sidebarReactLayoutMetrics = EmptyLayoutMetrics;
  _contentReactLayoutMetrics = EmptyLayoutMetrics;
  _listReactLayoutMetrics = EmptyLayoutMetrics;
  _sidebarMinWidth = 180;
  _sidebarWidth = 0;
  _contentMinWidth = 320;
  _listMinWidth = 240;
  _listWidth = 0;
  _hasList = NO;
  _sidebarCollapsed = NO;
  _sidebarCollapsedProp = NO;
  _needsPreferredDividerPositions = YES;
  _layingOutSplitView = NO;
  _splitViewPropsScheduled = NO;
  _lastSidebarWidth = -1;
  _lastContentWidth = -1;
  _lastListWidth = -1;
  _lastHeight = -1;
  _lastLayoutReady = NO;
  _appearanceName = @"system";
  _didPublishMount = NO;
  _startupPending = NO;
  _contentTitlebarHeight = 0;
  _contentTitlebarMaterialName = @"none";
  _contentTitlebarOverlayColorValue = nil;
  _contentTitlebarOverlayOpacity = 0;
  _sidebarTitlebarOverlayColorValue = nil;
  _sidebarTitlebarOverlayOpacity = 0;
  _dividerColorValue = nil;
  [self applyDividerColor:nil dark:nil];
  if (_contentGlassUnderSidebar || _sharedGlassTint) {
    [_splitViewController setSharedGlassWindow:nil];
    _contentGlassUnderSidebar = NO;
    _layingOutSplitView = _sharedGlassTint != nil;
    [self replaceSidebarItemWithPlain:NO allowsWindowCollapse:_layingOutSplitView];
    [self setSharedGlassTint:nil];
    _layingOutSplitView = NO;
  }
  [self setContentGlassTint:nil];
  [self removeContentTitlebarMaterial];
  [self removeSidebarTitlebarMaterial];
  [self applyAppearance];
  [self updateListItem];
  [self updateInspectorItem];
  [self updateSidebarCollapsed];
  [self updateInspectorCollapsed];
  [self updateSplitItemSizing];
#else
  for (UIView *subview in _sidebarContainer.subviews) {
    [subview removeFromSuperview];
  }
  for (UIView *subview in _contentContainer.subviews) {
    [subview removeFromSuperview];
  }
#endif
}

- (void)dealloc
{
#if TARGET_OS_OSX
  if (_resizeObserver) {
    [[NSNotificationCenter defaultCenter] removeObserver:_resizeObserver];
  }
#endif
}

+ (ComponentDescriptorProvider)componentDescriptorProvider
{
  return concreteComponentDescriptorProvider<SidebarSplitViewComponentDescriptor>();
}

@end

#if TARGET_OS_OSX
// Optional C entry points let the host and window manager share this lifecycle
// without requiring apps that do not use split views to link this package.
extern "C" void LegendPrepareSidebarSplitViewStartup(NSWindow *window, NSDictionary *configuration)
{
  if (![configuration isKindOfClass:NSDictionary.class] ||
      objc_getAssociatedObject(window, &RNSidebarSplitViewStartupKey)) {
    return;
  }
  RNSidebarSplitViewStartupView *view = [[RNSidebarSplitViewStartupView alloc]
    initWithFrame:window.contentView.bounds configuration:configuration];
  objc_setAssociatedObject(window, &RNSidebarSplitViewStartupKey, view, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
  window.appearance = view.appearance;
  [window.contentView addSubview:view];
  [window.contentView layoutSubtreeIfNeeded];
}

extern "C" BOOL LegendAttachSidebarSplitViewStartupRoot(NSWindow *window, NSView *rootView,
                                                        void (^installRoot)(void))
{
  RNSidebarSplitViewStartupView *view = objc_getAssociatedObject(window, &RNSidebarSplitViewStartupKey);
  if (!view) {
    return NO;
  }
  view.reactRoot = rootView;
  view.installReactRoot = installRoot;
  // A JavaScript error before the first mount posts no notification, so never keep this view indefinitely.
  __weak RNSidebarSplitViewStartupView *weakView = view;
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 5 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{ [weakView finish]; });
  // The split panes own their backgrounds. Do not carry the host's temporary
  // solid startup fill underneath AppKit's floating sidebar after the swap.
  if ([rootView respondsToSelector:@selector(setBackgroundColor:)]) {
    [(RCTUIView *)rootView setBackgroundColor:NSColor.clearColor];
  }
  rootView.layer.backgroundColor = NSColor.clearColor.CGColor;
  rootView.frame = window.contentView.bounds;
  if (view.waitsForReady) {
    // Mount React outside the window, so its views join it once, when finish installs the root.
    // Laying out here gives the surface its size before the first render.
    [rootView layoutSubtreeIfNeeded];
  } else {
    [window.contentView addSubview:rootView positioned:NSWindowBelow relativeTo:view];
  }
  return YES;
}

extern "C" void LegendFinishSidebarSplitViewStartup(NSWindow *window)
{
  RNSidebarSplitViewStartupView *view = objc_getAssociatedObject(window, &RNSidebarSplitViewStartupKey);
  [view finish];
}
#endif
