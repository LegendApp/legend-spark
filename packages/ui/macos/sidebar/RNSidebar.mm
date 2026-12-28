#import "RNSidebar.h"
#import "RNSparkLayoutDirection.h"

#import <react/renderer/components/RNSparkUISpec/ComponentDescriptors.h>
#import <react/renderer/components/RNSparkUISpec/EventEmitters.h>
#import <react/renderer/components/RNSparkUISpec/Props.h>
#import <react/renderer/components/RNSparkUISpec/RCTComponentViewHelpers.h>

using namespace facebook::react;

#if TARGET_OS_OSX
static NSUserInterfaceItemIdentifier const RNSidebarColumnIdentifier = @"RNSidebarColumn";
static NSUserInterfaceItemIdentifier const RNSidebarDataCellIdentifier = @"RNSidebarDataCell";
static NSUserInterfaceItemIdentifier const RNSidebarReactCellIdentifier = @"RNSidebarReactCell";
// Rows inset their title and count by this much from both cell edges; the count keeps this gap from the title.
static CGFloat const RNSidebarCellInset = 12;
static CGFloat const RNSidebarCountGap = 6;

@class RNSidebar;
@class RNSidebarItem;
@class RNSidebarNode;

typedef NS_ENUM(NSInteger, RNSidebarDisclosure) {
  RNSidebarDisclosureAbsent,
  RNSidebarDisclosureNone,
  RNSidebarDisclosureCollapsed,
  RNSidebarDisclosureExpanded,
};

// Chevron, symbol and title metrics of rich data rows.
static CGFloat const RNSidebarDisclosureWidth = 16;
static CGFloat const RNSidebarDisclosureSize = 10;
static CGFloat const RNSidebarSymbolWidth = 16;
static CGFloat const RNSidebarSymbolGap = 5;
static CGFloat const RNSidebarRichTrailingInset = 8;

@protocol RNSidebarRowActions <NSObject>
- (void)toggleDisclosureOfNode:(RNSidebarNode *)node;
- (void)tableRightMouseUp:(NSEvent *)event;
- (void)tableMouseDown:(NSEvent *)event;
@end

// One row of the outline: a data item or a React row, linked to its parent by ID.
@interface RNSidebarNode : NSObject
@property (nonatomic, copy) NSString *itemId;
@property (nonatomic, copy) NSString *title;
@property (nonatomic, copy) NSString *parentId;
@property (nonatomic, assign) BOOL selectable;
@property (nonatomic, assign) BOOL group;
@property (nonatomic, assign) NSInteger count;
@property (nonatomic, strong) NSMutableArray<RNSidebarNode *> *children;
@property (nonatomic, weak) RNSidebarItem *view;
// Rich data rows: an indent, an app-managed chevron and an SF Symbol before the title, and custom colors.
@property (nonatomic, copy) NSString *symbol;
@property (nonatomic, strong) NSColor *symbolColor;
@property (nonatomic, assign) CGFloat symbolSize;
@property (nonatomic, strong) NSColor *textColor;
@property (nonatomic, assign) CGFloat indent;
@property (nonatomic, assign) BOOL hasIndent;
@property (nonatomic, assign) RNSidebarDisclosure disclosure;
@property (nonatomic, strong) NSColor *disclosureColor;
@property (nonatomic, readonly) BOOL isRich;
@end

@implementation RNSidebarNode
- (instancetype)init
{
  if (self = [super init]) {
    _itemId = @"";
    _title = @"";
    _parentId = @"";
    _selectable = YES;
    _count = -1;
    _children = [NSMutableArray new];
    _symbolSize = 14;
  }
  return self;
}

- (BOOL)isRich
{
  return _symbol.length > 0 || _hasIndent || _disclosure != RNSidebarDisclosureAbsent;
}
@end

// #RRGGBB or #RRGGBBAA, as the JavaScript API validates; anything else is no color.
static NSColor *RNSidebarColorFromHex(id value)
{
  if (![value isKindOfClass:NSString.class]) return nil;
  NSString *hex = (NSString *)value;
  if (![hex hasPrefix:@"#"] || (hex.length != 7 && hex.length != 9)) return nil;
  unsigned long long rgba = 0;
  NSScanner *scanner = [NSScanner scannerWithString:[hex substringFromIndex:1]];
  if (![scanner scanHexLongLong:&rgba] || !scanner.atEnd) return nil;
  if (hex.length == 7) rgba = (rgba << 8) | 0xff;
  return [NSColor colorWithSRGBRed:((rgba >> 24) & 0xff) / 255.0 green:((rgba >> 16) & 0xff) / 255.0
                              blue:((rgba >> 8) & 0xff) / 255.0 alpha:(rgba & 0xff) / 255.0];
}

static NSImageView *RNSidebarSymbolView(void)
{
  NSImageView *view = [NSImageView new];
  view.imageScaling = NSImageScaleProportionallyDown;
  view.hidden = YES;
  return view;
}

// Draws the symbol as SFSymbol does: a square of its point size in medium scale, centered in its box.
static void RNSidebarSetSymbol(NSImageView *view, NSString *name, CGFloat size, NSColor *color)
{
  view.hidden = name.length == 0;
  if (view.hidden) { view.image = nil; return; }
  NSImage *image = [NSImage imageWithSystemSymbolName:name accessibilityDescription:nil];
  [image setTemplate:YES];
  view.image = image;
  view.symbolConfiguration = [NSImageSymbolConfiguration configurationWithPointSize:size weight:NSFontWeightRegular scale:NSImageSymbolScaleMedium];
  view.contentTintColor = color ?: NSColor.secondaryLabelColor;
}

// The chevron of a row whose expansion the app manages; VoiceOver can press it.
@interface RNSidebarDisclosureView : NSImageView
@property (nonatomic, weak) RNSidebarNode *node;
@property (nonatomic, weak) id<RNSidebarRowActions> actions;
@end

@implementation RNSidebarDisclosureView
- (NSView *)hitTest:(NSPoint)point
{
  return nil;
}

- (BOOL)isAccessibilityElement
{
  return !self.hidden;
}

- (NSAccessibilityRole)accessibilityRole
{
  return NSAccessibilityButtonRole;
}

- (NSString *)accessibilityLabel
{
  RNSidebarNode *node = _node;
  return [NSString stringWithFormat:@"%@ %@", node.disclosure == RNSidebarDisclosureExpanded ? @"Collapse" : @"Expand", node.title ?: @""];
}

- (BOOL)accessibilityPerformPress
{
  RNSidebarNode *node = _node;
  if (!node) return NO;
  [_actions toggleDisclosureOfNode:node];
  return YES;
}
@end

static NSTextField *RNSidebarCountField(void)
{
  NSTextField *field = [NSTextField labelWithString:@""];
  field.font = [NSFont monospacedDigitSystemFontOfSize:13 weight:NSFontWeightRegular];
  field.textColor = NSColor.secondaryLabelColor;
  field.hidden = YES;
  return field;
}

static void RNSidebarSetCount(NSTextField *field, NSInteger count)
{
  field.hidden = count < 0;
  field.stringValue = count < 0 ? @"" : [NSNumberFormatter localizedStringFromNumber:@(count) numberStyle:NSNumberFormatterDecimalStyle];
}

// The width a visible count takes from the trailing end of a row, including the inset and gap.
static CGFloat RNSidebarCountReserve(NSTextField *field)
{
  return !field || field.hidden ? 0 : ceil(field.intrinsicContentSize.width) + RNSidebarCellInset + RNSidebarCountGap;
}

// Places a visible count at the trailing edge, vertically centered.
static void RNSidebarLayoutCount(NSView *cell, NSTextField *field)
{
  if (!field || field.hidden) return;
  NSSize size = field.intrinsicContentSize;
  CGFloat width = ceil(size.width);
  BOOL rightToLeft = cell.userInterfaceLayoutDirection == NSUserInterfaceLayoutDirectionRightToLeft;
  CGFloat x = rightToLeft ? RNSidebarCellInset : NSWidth(cell.bounds) - RNSidebarCellInset - width;
  field.frame = NSMakeRect(x, round((NSHeight(cell.bounds) - size.height) / 2), width, size.height);
}

// A data row's title and optional count, inset at both ends and centered vertically, aligned to the row's
// layout direction.
@interface RNSidebarDataCell : NSTableCellView
@property (nonatomic, strong) NSTextField *countField;
@property (nonatomic, strong) RNSidebarDisclosureView *disclosureView;
@property (nonatomic, strong) NSImageView *symbolView;
@property (nonatomic, strong) RNSidebarNode *node;
@end

@implementation RNSidebarDataCell
- (void)bindNode:(RNSidebarNode *)node actions:(id<RNSidebarRowActions>)actions
{
  _node = node;
  if (!node.isRich && !_symbolView) return;
  if (!_symbolView) {
    _disclosureView = [RNSidebarDisclosureView new];
    _disclosureView.imageScaling = NSImageScaleProportionallyDown;
    _symbolView = RNSidebarSymbolView();
    [self addSubview:_disclosureView];
    [self addSubview:_symbolView];
  }
  _disclosureView.node = node;
  _disclosureView.actions = actions;
  BOOL chevron = node.disclosure == RNSidebarDisclosureCollapsed || node.disclosure == RNSidebarDisclosureExpanded;
  RNSidebarSetSymbol(_disclosureView, chevron ? (node.disclosure == RNSidebarDisclosureExpanded ? @"chevron.down" : @"chevron.right") : nil,
                     RNSidebarDisclosureSize, node.disclosureColor);
  RNSidebarSetSymbol(_symbolView, node.symbol, node.symbolSize, node.symbolColor);
}

// Lays out a box of the given width at x from the leading edge, mirrored in right-to-left layouts.
- (NSRect)leadingRect:(CGFloat)x width:(CGFloat)width height:(CGFloat)height
{
  BOOL rightToLeft = self.userInterfaceLayoutDirection == NSUserInterfaceLayoutDirectionRightToLeft;
  CGFloat y = round((NSHeight(self.bounds) - height) / 2);
  return NSMakeRect(rightToLeft ? NSWidth(self.bounds) - x - width : x, y, width, height);
}

- (void)layoutTitle
{
  NSTextField *title = self.textField;
  CGFloat height = title.intrinsicContentSize.height;
  BOOL rightToLeft = self.userInterfaceLayoutDirection == NSUserInterfaceLayoutDirectionRightToLeft;
  title.alignment = RNSparkLeadingTextAlignment(self.userInterfaceLayoutDirection);
  if (_node.isRich) {
    CGFloat x = _node.indent;
    if (_node.disclosure != RNSidebarDisclosureAbsent) {
      _disclosureView.frame = [self leadingRect:x + (RNSidebarDisclosureWidth - RNSidebarDisclosureSize) / 2 width:RNSidebarDisclosureSize height:RNSidebarDisclosureSize];
      x += RNSidebarDisclosureWidth;
    }
    if (_node.symbol.length > 0) {
      CGFloat size = _node.symbolSize;
      _symbolView.frame = [self leadingRect:x + (RNSidebarSymbolWidth - size) / 2 width:size height:size];
      x += RNSidebarSymbolWidth + RNSidebarSymbolGap;
    }
    CGFloat reserve = MAX(RNSidebarRichTrailingInset, RNSidebarCountReserve(_countField));
    title.frame = [self leadingRect:x width:MAX(0, NSWidth(self.bounds) - x - reserve) height:height];
    RNSidebarLayoutCount(self, _countField);
    return;
  }
  CGFloat reserve = MAX(RNSidebarCellInset, RNSidebarCountReserve(_countField));
  title.frame = NSMakeRect(rightToLeft ? reserve : RNSidebarCellInset, round((NSHeight(self.bounds) - height) / 2),
                           MAX(0, NSWidth(self.bounds) - RNSidebarCellInset - reserve), height);
  RNSidebarLayoutCount(self, _countField);
}

- (void)resizeSubviewsWithOldSize:(NSSize)oldSize
{
  [self layoutTitle];
}
@end

@interface RNSidebarRowView : NSTableRowView
@property (nonatomic, weak) NSOutlineView *outlineView;
@property (nonatomic, assign) BOOL contextHighlighted;
// The row the app shows a menu for, outlined inside its cell.
@property (nonatomic, assign) BOOL menuTarget;
@end

@implementation RNSidebarRowView
- (BOOL)isEmphasized
{
  if (self.outlineView.style == NSTableViewStyleSourceList && self.window) return self.window.isKeyWindow;
  return [super isEmphasized];
}

- (void)setEmphasized:(BOOL)emphasized
{
  if (self.outlineView.style == NSTableViewStyleSourceList && self.window) emphasized = self.window.isKeyWindow;
  [super setEmphasized:emphasized];
}

- (void)setContextHighlighted:(BOOL)contextHighlighted
{
  _contextHighlighted = contextHighlighted;
  self.needsDisplay = YES;
}

- (void)setMenuTarget:(BOOL)menuTarget
{
  if (_menuTarget == menuTarget) return;
  _menuTarget = menuTarget;
  self.needsDisplay = YES;
}

- (void)drawRect:(NSRect)dirtyRect
{
  [super drawRect:dirtyRect];

  if (_menuTarget && self.numberOfColumns > 0) {
    NSView *cell = [self viewAtColumn:0];
    if (cell) {
      // A 2 pt border 2 pt inside the cell's sides and 1 pt inside its top and bottom, with a 6 pt outer radius.
      NSBezierPath *path = [NSBezierPath bezierPathWithRoundedRect:NSInsetRect(cell.frame, 3, 2) xRadius:5 yRadius:5];
      [NSColor.controlAccentColor setStroke];
      path.lineWidth = 2;
      [path stroke];
    }
  }

  if (!_contextHighlighted) {
    return;
  }

  NSRect borderRect = NSInsetRect(self.bounds, 8, 1);
  NSBezierPath *path = [NSBezierPath bezierPathWithRoundedRect:borderRect xRadius:6 yRadius:6];
  [[NSColor.controlAccentColor colorWithAlphaComponent:0.8] setStroke];
  path.lineWidth = 2;
  [path stroke];
}
@end

@interface RNSidebarTableView : NSOutlineView
@property (nonatomic, readonly) BOOL handlingRightClick;
@property (nonatomic, weak) id<RNSidebarRowActions> actions;
@end

@implementation RNSidebarTableView
- (BOOL)validateProposedFirstResponder:(NSResponder *)responder forEvent:(NSEvent *)event
{
  return YES;
}

- (void)mouseDown:(NSEvent *)event
{
  // AppKit tracks the mouse until its release inside super.
  [_actions tableMouseDown:event];
  [super mouseDown:event];
}

- (void)rightMouseDown:(NSEvent *)event
{
  _handlingRightClick = YES;
  [self.window makeFirstResponder:self];
  [super rightMouseDown:event];
  _handlingRightClick = NO;
}

- (void)rightMouseUp:(NSEvent *)event
{
  _handlingRightClick = YES;
  [_actions tableRightMouseUp:event];
  [super rightMouseUp:event];
  _handlingRightClick = NO;
}
@end

@interface RNSidebarItem () <RCTSidebarItemViewProtocol>
@property (nonatomic, copy) NSString *itemId;
@property (nonatomic, copy) NSString *parentId;
@property (nonatomic, assign) BOOL selectable;
@property (nonatomic, assign) BOOL group;
@property (nonatomic, assign) NSInteger count;
@property (nonatomic, assign) CGFloat rowHeight;
@property (nonatomic, assign) BOOL autoHeight;
@property (nonatomic, assign) CGFloat measuredHeight;
@property (nonatomic, assign) CGFloat reportedWidth;
@property (nonatomic, weak) RNSidebar *sidebar;
- (void)reportContentWidth:(CGFloat)width;
@end

// Hosts a React row beside its optional count. The row takes the cell's width less the count, which
// depends on the outline level, so it is reported to the row for Yoga to apply.
@interface RNSidebarReactCell : NSTableCellView
- (void)bindItem:(RNSidebarItem *)item;
- (void)layoutItem;
@end

@implementation RNSidebarReactCell {
  RNSidebarItem *_item;
  NSTextField *_countField;
}

- (void)prepareForReuse
{
  [super prepareForReuse];
  [_item removeFromSuperview];
  // AppKit must lay out the new item even when it gives the cell the same size.
  [self setFrameSize:NSZeroSize];
}

- (void)willRemoveSubview:(NSView *)subview
{
  [super willRemoveSubview:subview];
  if (subview == _item) _item = nil;
}

- (void)bindItem:(RNSidebarItem *)item
{
  [item removeFromSuperview];
  _item = item;
  item.autoresizingMask = NSViewNotSizable;
  [self addSubview:item positioned:NSWindowBelow relativeTo:_countField];
  if (item.count >= 0 && !_countField) {
    _countField = RNSidebarCountField();
    [self addSubview:_countField];
  }
  RNSidebarSetCount(_countField, item.count);
}

- (void)layoutItem
{
  if (!_item) return;
  CGFloat reserve = RNSidebarCountReserve(_countField);
  CGFloat width = MAX(0, NSWidth(self.bounds) - reserve);
  BOOL rightToLeft = self.userInterfaceLayoutDirection == NSUserInterfaceLayoutDirectionRightToLeft;
  _item.frame = NSMakeRect(rightToLeft ? reserve : 0, 0, width, NSHeight(self.bounds));
  RNSidebarLayoutCount(self, _countField);
  if (NSWidth(self.bounds) > 0) [_item reportContentWidth:width];
}

- (void)resizeSubviewsWithOldSize:(NSSize)oldSize
{
  [self layoutItem];
}
@end

@interface RNSidebar () <NSOutlineViewDataSource, NSOutlineViewDelegate, RCTSidebarViewProtocol, RNSidebarRowActions>
- (void)sidebarItemDidChange:(RNSidebarItem *)item;
- (void)setContextHighlightedItem:(nullable RNSidebarItem *)item;
@end

#else
@interface RNSidebar () <RCTSidebarViewProtocol>
@end

@interface RNSidebarItem () <RCTSidebarItemViewProtocol>
@end
#endif

@implementation RNSidebarItem

- (instancetype)init
{
  if (self = [super init]) {
    _props = std::make_shared<const SidebarItemProps>();
#if TARGET_OS_OSX
    _itemId = @"";
    _parentId = @"";
    _selectable = YES;
    _count = -1;
    _rowHeight = 0;
    _autoHeight = NO;
    _measuredHeight = 0;
    self.wantsLayer = YES;
#endif
  }
  return self;
}

#if TARGET_OS_OSX
- (BOOL)isFlipped
{
  return YES;
}

- (void)reportContentWidth:(CGFloat)width
{
  const auto eventEmitter = std::static_pointer_cast<const SidebarItemEventEmitter>(_eventEmitter);
  if (!eventEmitter || width <= 0 || width == _reportedWidth) {
    return;
  }

  _reportedWidth = width;
  eventEmitter->onSidebarItemLayout(SidebarItemEventEmitter::OnSidebarItemLayout{.width = width});
}

- (void)rightMouseDown:(NSEvent *)event
{
  [_sidebar setContextHighlightedItem:_selectable && !_group ? self : nil];
  [super rightMouseDown:event];
}

- (void)rightMouseUp:(NSEvent *)event
{
  const auto eventEmitter = std::static_pointer_cast<const SidebarItemEventEmitter>(_eventEmitter);
  if (eventEmitter) {
    NSPoint locationInWindow = event.locationInWindow;
    NSPoint locationInView = [self convertPoint:locationInWindow fromView:nil];
    CGFloat contentViewHeight = self.window.contentView.bounds.size.height;
    CGFloat pageY = contentViewHeight > 0 ? contentViewHeight - locationInWindow.y : locationInWindow.y;
    NSEventModifierFlags modifierFlags = event.modifierFlags;

    eventEmitter->onRightClick(SidebarItemEventEmitter::OnRightClick{
      .altKey = (modifierFlags & NSEventModifierFlagOption) != 0,
      .button = 2,
      .ctrlKey = (modifierFlags & NSEventModifierFlagControl) != 0,
      .metaKey = (modifierFlags & NSEventModifierFlagCommand) != 0,
      .pageX = locationInWindow.x,
      .pageY = pageY,
      .shiftKey = (modifierFlags & NSEventModifierFlagShift) != 0,
      .x = locationInView.x,
      .y = locationInView.y,
    });
  }

  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.1 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
    [self.sidebar setContextHighlightedItem:nil];
  });

  [super rightMouseUp:event];
}
#endif

- (void)updateProps:(Props::Shared const &)props oldProps:(Props::Shared const &)oldProps
{
  const auto &newProps = *std::static_pointer_cast<SidebarItemProps const>(props);

#if TARGET_OS_OSX
  NSString *itemId = [NSString stringWithUTF8String:newProps.itemId.c_str()];
  NSString *parentId = [NSString stringWithUTF8String:newProps.parentId.c_str()];
  // Style changes (such as the reported width) leave the outline alone; only row properties reload it.
  const BOOL rowChanged = ![itemId isEqualToString:_itemId] || ![parentId isEqualToString:_parentId] || newProps.selectable != _selectable ||
    newProps.group != _group || newProps.count != _count || newProps.rowHeight != _rowHeight || newProps.autoHeight != _autoHeight;
  _itemId = itemId;
  _parentId = parentId;
  _selectable = newProps.selectable;
  _group = newProps.group;
  _count = newProps.count;
  _rowHeight = newProps.rowHeight;
  _autoHeight = newProps.autoHeight;
  if (rowChanged) [_sidebar sidebarItemDidChange:self];
#endif

  [super updateProps:props oldProps:oldProps];
}

- (void)updateLayoutMetrics:(const LayoutMetrics &)layoutMetrics
           oldLayoutMetrics:(const LayoutMetrics &)oldLayoutMetrics
{
  [super updateLayoutMetrics:layoutMetrics oldLayoutMetrics:oldLayoutMetrics];

#if TARGET_OS_OSX
  CGFloat height = layoutMetrics.frame.size.height;
  if (height > 0 && fabs(height - _measuredHeight) > 0.5) {
    _measuredHeight = height;
    if (_autoHeight) {
      [_sidebar sidebarItemDidChange:self];
    }
  }

  if (_sidebar && [self.superview isKindOfClass:RNSidebarReactCell.class]) {
    [(RNSidebarReactCell *)self.superview layoutItem];
  }
#endif
}

- (void)prepareForRecycle
{
  [super prepareForRecycle];

#if TARGET_OS_OSX
  _itemId = @"";
  _parentId = @"";
  _selectable = YES;
  _group = NO;
  _count = -1;
  _rowHeight = 0;
  _autoHeight = NO;
  _measuredHeight = 0;
  _reportedWidth = 0;
  _sidebar = nil;
#endif
}

+ (ComponentDescriptorProvider)componentDescriptorProvider
{
  return concreteComponentDescriptorProvider<SidebarItemComponentDescriptor>();
}

@end

@implementation RNSidebar {
#if TARGET_OS_OSX
  NSScrollView *_scrollView;
  RNSidebarTableView *_tableView;
  NSTableColumn *_tableColumn;
  NSMutableArray<RNSidebarItem *> *_itemViews;
  NSArray<RNSidebarNode *> *_dataItems;
  NSArray<RNSidebarNode *> *_roots;
  NSArray<NSString *> *_selectedIds;
  NSMutableSet<NSString *> *_collapsedIds;
  NSString *_appliedCollapsedIdsJson;
  NSArray<NSString *> *_scrolledSelectedIds;
  NSDictionary<NSString *, RNSidebarNode *> *_nodesById;
  CGFloat _contentInsetTop;
  CGFloat _defaultRowHeight;
  NSSize _lastReportedSize;
  RNSidebarItem *_contextHighlightedItem;
  NSString *_contextMenuTargetId;
  CGFloat _lastReportedRowWidth;
  BOOL _updatingSelection;
  BOOL _applyingExpansion;
  BOOL _rightToLeft;
#else
  RCTPlatformView *_placeholderView;
#endif
}

- (instancetype)init
{
  if (self = [super init]) {
    _props = std::make_shared<const SidebarProps>();

#if TARGET_OS_OSX
    _itemViews = [NSMutableArray new];
    _dataItems = @[];
    _roots = @[];
    _selectedIds = @[];
    _collapsedIds = [NSMutableSet new];
    _contentInsetTop = 0;
    _defaultRowHeight = 28;
    _lastReportedSize = NSZeroSize;
    _lastReportedRowWidth = 0;
    _rightToLeft = NO;
    _contextMenuTargetId = @"";
    self.wantsLayer = YES;
    [self setupSidebar];
#else
    _placeholderView = [RCTPlatformView new];
    self.contentView = _placeholderView;
#endif
  }
  return self;
}

#if TARGET_OS_OSX
- (BOOL)isFlipped
{
  return YES;
}

- (void)setupSidebar
{
  _tableView = [RNSidebarTableView new];
  _tableView.allowsEmptySelection = YES;
  _tableView.allowsMultipleSelection = NO;
  _tableView.backgroundColor = NSColor.clearColor;
  _tableView.columnAutoresizingStyle = NSTableViewUniformColumnAutoresizingStyle;
  _tableView.dataSource = self;
  _tableView.delegate = self;
  _tableView.focusRingType = NSFocusRingTypeNone;
  _tableView.gridStyleMask = NSTableViewGridNone;
  _tableView.headerView = nil;
  _tableView.intercellSpacing = NSMakeSize(0, 0);
  _tableView.rowHeight = _defaultRowHeight;
  _tableView.usesAlternatingRowBackgroundColors = NO;
  _tableView.floatsGroupRows = NO;
  _tableView.autoresizesOutlineColumn = NO;
  _tableView.target = self;
  _tableView.actions = self;
  _tableView.action = @selector(rowClicked:);
  [_tableView setDraggingSourceOperationMask:NSDragOperationMove | NSDragOperationCopy forLocal:YES];
  _tableView.doubleAction = @selector(rowDoubleClicked:);

  _tableView.style = NSTableViewStyleSourceList;
  // Follows the React layout direction (updateLayoutMetrics), not the application's.
  _tableView.userInterfaceLayoutDirection = NSUserInterfaceLayoutDirectionLeftToRight;

  _tableColumn = [[NSTableColumn alloc] initWithIdentifier:RNSidebarColumnIdentifier];
  _tableColumn.resizingMask = NSTableColumnAutoresizingMask;
  [_tableView addTableColumn:_tableColumn];
  _tableView.outlineTableColumn = _tableColumn;

  _scrollView = [NSScrollView new];
  _scrollView.autohidesScrollers = YES;
  _scrollView.backgroundColor = NSColor.clearColor;
  _scrollView.borderType = NSNoBorder;
  _scrollView.documentView = _tableView;
  _scrollView.drawsBackground = NO;
  _scrollView.hasHorizontalScroller = NO;
  _scrollView.hasVerticalScroller = YES;

  [self addSubview:_scrollView];
}

static NSArray<NSString *> *RNSidebarStringsFromJson(std::string const &json)
{
  NSString *jsonString = [NSString stringWithUTF8String:json.c_str()];
  if (jsonString.length == 0) return @[];
  id parsed = [NSJSONSerialization JSONObjectWithData:[jsonString dataUsingEncoding:NSUTF8StringEncoding] options:0 error:nil];
  if (![parsed isKindOfClass:NSArray.class]) return @[];
  NSMutableArray<NSString *> *strings = [NSMutableArray new];
  for (id value in (NSArray *)parsed) if ([value isKindOfClass:NSString.class]) [strings addObject:value];
  return strings;
}

static std::string RNSidebarJsonFromStrings(NSArray<NSString *> *strings)
{
  NSData *data = [NSJSONSerialization dataWithJSONObject:strings options:NSJSONWritingWithoutEscapingSlashes error:nil];
  return data ? std::string((const char *)data.bytes, data.length) : "[]";
}

- (NSArray<RNSidebarNode *> *)itemsFromJson:(std::string const &)json
{
  NSString *jsonString = [NSString stringWithUTF8String:json.c_str()];
  if (jsonString.length == 0) {
    return @[];
  }

  NSData *data = [jsonString dataUsingEncoding:NSUTF8StringEncoding];
  id parsed = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
  if (![parsed isKindOfClass:NSArray.class]) {
    return @[];
  }

  NSMutableArray<RNSidebarNode *> *items = [NSMutableArray new];
  for (id rawItem in (NSArray *)parsed) {
    if (![rawItem isKindOfClass:NSDictionary.class]) {
      continue;
    }

    NSDictionary *dictionary = (NSDictionary *)rawItem;
    NSString *itemId = [dictionary[@"id"] isKindOfClass:NSString.class] ? dictionary[@"id"] : nil;
    NSString *title = [dictionary[@"title"] isKindOfClass:NSString.class] ? dictionary[@"title"] : nil;
    if (itemId.length == 0 || title.length == 0) {
      continue;
    }

    RNSidebarNode *item = [RNSidebarNode new];
    item.itemId = itemId;
    item.title = title;
    item.selectable = ![dictionary[@"selectable"] isKindOfClass:NSNumber.class] || [dictionary[@"selectable"] boolValue];
    item.group = [dictionary[@"group"] isKindOfClass:NSNumber.class] && [dictionary[@"group"] boolValue];
    item.count = [dictionary[@"count"] isKindOfClass:NSNumber.class] ? MAX(-1, [dictionary[@"count"] integerValue]) : -1;
    item.parentId = [dictionary[@"parentId"] isKindOfClass:NSString.class] ? dictionary[@"parentId"] : @"";
    item.symbol = [dictionary[@"symbol"] isKindOfClass:NSString.class] ? dictionary[@"symbol"] : nil;
    item.symbolColor = RNSidebarColorFromHex(dictionary[@"symbolColor"]);
    if ([dictionary[@"symbolSize"] isKindOfClass:NSNumber.class]) item.symbolSize = MAX(1, [dictionary[@"symbolSize"] doubleValue]);
    item.textColor = RNSidebarColorFromHex(dictionary[@"color"]);
    item.hasIndent = [dictionary[@"indent"] isKindOfClass:NSNumber.class];
    item.indent = item.hasIndent ? [dictionary[@"indent"] doubleValue] : 0;
    NSString *disclosure = [dictionary[@"disclosure"] isKindOfClass:NSString.class] ? dictionary[@"disclosure"] : nil;
    item.disclosure = [disclosure isEqualToString:@"expanded"] ? RNSidebarDisclosureExpanded
      : [disclosure isEqualToString:@"collapsed"] ? RNSidebarDisclosureCollapsed
      : [disclosure isEqualToString:@"none"] ? RNSidebarDisclosureNone : RNSidebarDisclosureAbsent;
    item.disclosureColor = RNSidebarColorFromHex(dictionary[@"disclosureColor"]);
    [items addObject:item];
  }

  return items;
}

- (BOOL)usesReactChildren
{
  return _itemViews.count > 0;
}

// Links rows to their parents by ID, in row order. A row whose parent is unknown is a root.
- (NSArray<RNSidebarNode *> *)buildRoots
{
  NSMutableArray<RNSidebarNode *> *nodes = [NSMutableArray new];
  if (_dataItems.count > 0) {
    // SidebarItem children draw the data rows with their IDs; the rest use native cells.
    NSMutableDictionary<NSString *, RNSidebarItem *> *views = [NSMutableDictionary new];
    for (RNSidebarItem *view in _itemViews) views[view.itemId] = view;
    for (RNSidebarNode *node in _dataItems) {
      [node.children removeAllObjects];
      node.view = views[node.itemId];
    }
    [nodes addObjectsFromArray:_dataItems];
  } else if (self.usesReactChildren) {
    for (RNSidebarItem *view in _itemViews) {
      RNSidebarNode *node = [RNSidebarNode new];
      node.itemId = view.itemId;
      node.parentId = view.parentId;
      node.selectable = view.selectable;
      node.group = view.group;
      node.count = view.count;
      node.view = view;
      [nodes addObject:node];
    }
  }

  NSMutableDictionary<NSString *, RNSidebarNode *> *byId = [NSMutableDictionary new];
  NSMutableArray<RNSidebarNode *> *roots = [NSMutableArray new];
  for (RNSidebarNode *node in nodes) {
    RNSidebarNode *parent = node.parentId.length > 0 ? byId[node.parentId] : nil;
    if (parent) [parent.children addObject:node];
    else [roots addObject:node];
    byId[node.itemId] = node;
  }
  _nodesById = byId;
  return roots;
}

- (NSString *)itemIdAtRow:(NSInteger)row
{
  RNSidebarNode *node = [_tableView itemAtRow:row];
  return node ? node.itemId : @"";
}

- (BOOL)isRowSelectable:(NSInteger)row
{
  RNSidebarNode *node = [_tableView itemAtRow:row];
  return node && node.selectable && !node.group;
}

- (void)reloadRows
{
  _roots = [self buildRoots];
  _tableView.rowHeight = _defaultRowHeight;
  [_tableView reloadData];
  [self applyExpansion];
  [self updateSelection];
  [self setNeedsLayout:YES];
}

// Rows are rebuilt on every reload, so expansion is kept by ID and reapplied, outermost first.
- (void)applyExpansion
{
  _applyingExpansion = YES;
  NSMutableArray<RNSidebarNode *> *pending = [_roots mutableCopy];
  while (pending.count > 0) {
    RNSidebarNode *node = pending.firstObject;
    [pending removeObjectAtIndex:0];
    if (node.children.count == 0) continue;
    if ([_collapsedIds containsObject:node.itemId]) {
      [_tableView collapseItem:node];
    } else {
      [_tableView expandItem:node];
      [pending addObjectsFromArray:node.children];
    }
  }
  _applyingExpansion = NO;
}

- (void)sidebarItemDidChange:(RNSidebarItem *)item
{
  if (![_itemViews containsObject:item]) {
    return;
  }

  [self reloadRows];
}

- (NSInteger)rowForItemView:(RNSidebarItem *)item
{
  for (NSInteger row = 0; row < _tableView.numberOfRows; row++) {
    if (((RNSidebarNode *)[_tableView itemAtRow:row]).view == item) return row;
  }
  return -1;
}

- (void)setContextHighlightedItem:(RNSidebarItem *)item
{
  if (item && !std::static_pointer_cast<const SidebarProps>(_props)->contextHighlightEnabled) return;
  RNSidebarItem *previous = _contextHighlightedItem;
  _contextHighlightedItem = item;

  for (RNSidebarItem *view in @[ previous ?: NSNull.null, item ?: NSNull.null ]) {
    if (![view isKindOfClass:RNSidebarItem.class]) continue;
    NSInteger row = [self rowForItemView:view];
    RNSidebarRowView *rowView = row < 0 ? nil : (RNSidebarRowView *)[_tableView rowViewAtRow:row makeIfNecessary:NO];
    if ([rowView isKindOfClass:RNSidebarRowView.class]) rowView.contextHighlighted = view == item;
  }
}

- (void)updateSelection
{
  if (_updatingSelection) {
    return;
  }

  NSMutableIndexSet *rows = [NSMutableIndexSet new];
  for (NSString *selectedId in _selectedIds) {
    for (NSInteger row = 0; row < _tableView.numberOfRows; row++) {
      if ([[self itemIdAtRow:row] isEqualToString:selectedId]) {
        [rows addIndex:(NSUInteger)row];
        break;
      }
    }
    if (!_tableView.allowsMultipleSelection) break;
  }

  _updatingSelection = YES;
  if (rows.count > 0) {
    [_tableView selectRowIndexes:rows byExtendingSelection:NO];
  } else {
    [_tableView deselectAll:nil];
  }
  _updatingSelection = NO;
  [self scrollToSelectionIfNeeded];
}

// Reloads reapply an unchanged selection; only a new one scrolls into view. Before the list has a height,
// scrolling would push the first rows out of view, so it waits for the first layout.
- (void)scrollToSelectionIfNeeded
{
  if ([_selectedIds isEqualToArray:_scrolledSelectedIds] || NSHeight(_scrollView.contentView.bounds) <= 0) {
    return;
  }

  _scrolledSelectedIds = _selectedIds;
  NSInteger lastRow = _tableView.selectedRow;
  if (lastRow >= 0) [_tableView scrollRowToVisible:lastRow];
}

- (void)reportLayoutIfNeeded
{
  if (self.bounds.size.width <= 0 || self.bounds.size.height <= 0) {
    return;
  }

  if (NSEqualSizes(_lastReportedSize, self.bounds.size)) {
    return;
  }

  _lastReportedSize = self.bounds.size;
  const auto eventEmitter = std::static_pointer_cast<const SidebarEventEmitter>(_eventEmitter);
  if (eventEmitter) {
    eventEmitter->onSidebarLayout(SidebarEventEmitter::OnSidebarLayout{
      .height = self.bounds.size.height,
      .width = self.bounds.size.width,
    });
  }
}

// React rows are laid out by Yoga, so their width is reported for the Sidebar to apply: the column the
// source-list table fits inside its clip view, which excludes the row insets and a legacy scroller.
// Rows that are indented or show a count report their own, narrower width (RNSidebarReactCell).
- (void)reportRowWidthIfNeeded
{
  CGFloat width = _tableColumn.width;
  const auto eventEmitter = std::static_pointer_cast<const SidebarEventEmitter>(_eventEmitter);
  if (!eventEmitter || width <= 0 || width == _lastReportedRowWidth) {
    return;
  }

  _lastReportedRowWidth = width;
  eventEmitter->onSidebarRowLayout(SidebarEventEmitter::OnSidebarRowLayout{.width = width});
}

- (void)outlineViewColumnDidResize:(NSNotification *)notification
{
  [self reportRowWidthIfNeeded];
}

- (void)mountChildComponentView:(RCTUIView<RCTComponentViewProtocol> *)childComponentView
                          index:(NSInteger)index
{
  if ([childComponentView isKindOfClass:RNSidebarItem.class]) {
    RNSidebarItem *item = (RNSidebarItem *)childComponentView;
    item.sidebar = self;
    NSUInteger safeIndex = MIN((NSUInteger)MAX(index, 0), _itemViews.count);
    [_itemViews insertObject:item atIndex:safeIndex];
    [self reloadRows];
    return;
  }

  [super mountChildComponentView:childComponentView index:index];
}

- (void)unmountChildComponentView:(RCTUIView<RCTComponentViewProtocol> *)childComponentView
                            index:(NSInteger)index
{
  if ([childComponentView isKindOfClass:RNSidebarItem.class]) {
    RNSidebarItem *item = (RNSidebarItem *)childComponentView;
    [item removeFromSuperview];
    item.sidebar = nil;
    if (_contextHighlightedItem == item) _contextHighlightedItem = nil;
    [_itemViews removeObject:item];
    [self reloadRows];
    return;
  }

  [super unmountChildComponentView:childComponentView index:index];
}

- (NSInteger)outlineView:(NSOutlineView *)outlineView numberOfChildrenOfItem:(id)item
{
  return (NSInteger)(item ? ((RNSidebarNode *)item).children.count : _roots.count);
}

- (id)outlineView:(NSOutlineView *)outlineView child:(NSInteger)index ofItem:(id)item
{
  return item ? ((RNSidebarNode *)item).children[index] : _roots[index];
}

- (BOOL)outlineView:(NSOutlineView *)outlineView isItemExpandable:(id)item
{
  return ((RNSidebarNode *)item).children.count > 0;
}

- (BOOL)outlineView:(NSOutlineView *)outlineView isGroupItem:(id)item
{
  return ((RNSidebarNode *)item).group;
}

- (CGFloat)outlineView:(NSOutlineView *)outlineView heightOfRowByItem:(id)item
{
  RNSidebarItem *view = ((RNSidebarNode *)item).view;
  if (!view) {
    return _defaultRowHeight;
  }

  if (view.rowHeight > 0) {
    return view.rowHeight;
  }

  if (view.autoHeight) {
    if (view.measuredHeight > 0) {
      return view.measuredHeight;
    }

    if (view.frame.size.height > 0) {
      return view.frame.size.height;
    }
  }

  return _defaultRowHeight;
}

- (NSView *)outlineView:(NSOutlineView *)outlineView viewForTableColumn:(NSTableColumn *)tableColumn item:(id)item
{
  RNSidebarNode *node = item;
  RNSidebarItem *view = node.view;
  if (view) {
    RNSidebarReactCell *cell = [outlineView makeViewWithIdentifier:RNSidebarReactCellIdentifier owner:self];
    if (!cell) {
      cell = [[RNSidebarReactCell alloc] initWithFrame:NSZeroRect];
      cell.identifier = RNSidebarReactCellIdentifier;
    }
    cell.userInterfaceLayoutDirection = _tableView.userInterfaceLayoutDirection;
    [cell bindItem:view];
    return cell;
  }

  RNSidebarDataCell *cell = [outlineView makeViewWithIdentifier:RNSidebarDataCellIdentifier owner:self];
  if (!cell) {
    cell = [RNSidebarDataCell new];
    cell.identifier = RNSidebarDataCellIdentifier;

    NSTextField *textField = [NSTextField labelWithString:@""];
    textField.lineBreakMode = NSLineBreakByTruncatingTail;

    cell.textField = textField;
    cell.countField = RNSidebarCountField();
    [cell addSubview:textField];
    [cell addSubview:cell.countField];
  }

  // Group rows use the source list's section-header type: 11 pt semibold, secondary label color.
  cell.textField.font = node.group ? [NSFont systemFontOfSize:11 weight:NSFontWeightSemibold] : [NSFont systemFontOfSize:13 weight:NSFontWeightRegular];
  cell.textField.textColor = node.textColor ?: (node.group ? NSColor.secondaryLabelColor : NSColor.labelColor);
  [cell bindNode:node actions:self];
  cell.userInterfaceLayoutDirection = _tableView.userInterfaceLayoutDirection;
  cell.textField.stringValue = node.title;
  RNSidebarSetCount(cell.countField, node.count);
  [cell layoutTitle];
  return cell;
}

- (BOOL)outlineView:(NSOutlineView *)outlineView shouldSelectItem:(id)item
{
  if (_tableView.handlingRightClick) {
    return NO;
  }

  RNSidebarNode *node = item;
  return node.selectable && !node.group;
}

- (NSString *)outlineView:(NSOutlineView *)outlineView typeSelectStringForTableColumn:(NSTableColumn *)tableColumn item:(id)item
{
  RNSidebarNode *node = item;
  return node.view ? node.view.accessibilityLabel : node.title;
}

- (NSTableRowView *)outlineView:(NSOutlineView *)outlineView rowViewForItem:(id)item
{
  RNSidebarRowView *rowView = [RNSidebarRowView new];
  rowView.outlineView = outlineView;
  RNSidebarItem *view = ((RNSidebarNode *)item).view;
  rowView.contextHighlighted = view && view == _contextHighlightedItem;
  rowView.menuTarget = [((RNSidebarNode *)item).itemId isEqualToString:_contextMenuTargetId];
  return rowView;
}

- (void)outlineViewSelectionDidChange:(NSNotification *)notification
{
  if (_updatingSelection) {
    return;
  }

  NSMutableArray<NSString *> *visible = [NSMutableArray new];
  [_tableView.selectedRowIndexes enumerateIndexesUsingBlock:^(NSUInteger row, BOOL *stop) {
    [visible addObject:[self itemIdAtRow:(NSInteger)row]];
  }];
  NSMutableArray<NSString *> *hidden = [NSMutableArray new], *shown = [NSMutableArray new];
  for (NSString *selectedId in _selectedIds) {
    RNSidebarNode *node = _nodesById[selectedId];
    [(node && [_tableView rowForItem:node] < 0 ? hidden : shown) addObject:selectedId];
  }
  // A collapsing section deselects the rows it hides; the selection itself is unchanged and returns on expand.
  if ([[NSSet setWithArray:visible] isEqualToSet:[NSSet setWithArray:shown]]) {
    return;
  }

  // In multiple selection, rows inside collapsed sections stay selected while the user changes the visible ones.
  NSMutableArray<NSString *> *ids = _tableView.allowsMultipleSelection ? hidden : [NSMutableArray new];
  [ids addObjectsFromArray:visible];
  _selectedIds = ids;
  const auto eventEmitter = std::static_pointer_cast<const SidebarEventEmitter>(_eventEmitter);
  if (eventEmitter) {
    eventEmitter->onSidebarSelectionChange(SidebarEventEmitter::OnSidebarSelectionChange{
      .id = std::string([self itemIdAtRow:_tableView.selectedRow].UTF8String),
      .idsJson = RNSidebarJsonFromStrings(ids),
    });
  }
}

- (void)expansionDidChange:(NSNotification *)notification expanded:(BOOL)expanded
{
  if (_applyingExpansion) {
    return;
  }

  RNSidebarNode *node = notification.userInfo[@"NSObject"];
  NSString *itemId = node.itemId;
  // AppKit also collapses and restores the rows nested in a section the user toggles; those keep their own
  // state. Only a change of state, on a row whose ancestors are expanded, is the user's.
  if (itemId.length == 0 || expanded != [_collapsedIds containsObject:itemId]) return;
  for (id parent = [_tableView parentForItem:node]; parent; parent = [_tableView parentForItem:parent]) {
    if (![_tableView isItemExpanded:parent]) return;
  }
  if (expanded) [_collapsedIds removeObject:itemId];
  else [_collapsedIds addObject:itemId];
  // Rows inside an expanded section were collapsed with it or never expanded: restore their own state.
  if (expanded) [self applyExpansion];

  const auto eventEmitter = std::static_pointer_cast<const SidebarEventEmitter>(_eventEmitter);
  if (eventEmitter) {
    eventEmitter->onSidebarExpandedChange(SidebarEventEmitter::OnSidebarExpandedChange{
      .expanded = (bool)expanded,
      .id = std::string(itemId.UTF8String),
    });
  }
}

- (void)outlineViewItemDidExpand:(NSNotification *)notification
{
  [self expansionDidChange:notification expanded:YES];
  [self updateSelection];
}

- (void)outlineViewItemDidCollapse:(NSNotification *)notification
{
  [self expansionDidChange:notification expanded:NO];
}

- (id<NSPasteboardWriting>)outlineView:(NSOutlineView *)outlineView pasteboardWriterForItem:(id)item
{
  RNSidebarNode *node = item;
  if (!std::static_pointer_cast<const SidebarProps>(_props)->fileDropEnabled || !node.selectable || !node.itemId.isAbsolutePath) return nil;
  return [NSURL fileURLWithPath:node.itemId isDirectory:NO];
}

- (RNSidebarNode *)fileDropTarget:(id<NSDraggingInfo>)info
{
  NSPoint point = [_tableView convertPoint:info.draggingLocation fromView:nil];
  NSInteger row = [_tableView rowAtPoint:point];
  return row < 0 ? nil : [_tableView itemAtRow:row];
}

- (NSDragOperation)outlineView:(NSOutlineView *)outlineView validateDrop:(id<NSDraggingInfo>)info proposedItem:(id)item proposedChildIndex:(NSInteger)index
{
  RNSidebarNode *target = [self fileDropTarget:info];
  if (!target || !std::static_pointer_cast<const SidebarProps>(_props)->fileDropEnabled) return NSDragOperationNone;
  [outlineView setDropItem:target dropChildIndex:NSOutlineViewDropOnItemIndex];
  if (NSEvent.modifierFlags & NSEventModifierFlagCommand) return NSDragOperationCopy;
  // AppKit can omit Move for external URLs even when the source offered it.
  if (info.draggingSourceOperationMask & NSDragOperationMove) return NSDragOperationMove;
  return (info.draggingSourceOperationMask & NSDragOperationGeneric) ? NSDragOperationGeneric : NSDragOperationCopy;
}

- (BOOL)outlineView:(NSOutlineView *)outlineView acceptDrop:(id<NSDraggingInfo>)info item:(id)item childIndex:(NSInteger)index
{
  RNSidebarNode *target = [self fileDropTarget:info];
  const auto emitter = std::static_pointer_cast<const SidebarEventEmitter>(_eventEmitter);
  if (!target || !emitter || !std::static_pointer_cast<const SidebarProps>(_props)->fileDropEnabled) return NO;
  NSArray *urls = [info.draggingPasteboard readObjectsForClasses:@[NSURL.class] options:@{NSPasteboardURLReadingFileURLsOnlyKey: @YES}];
  NSMutableArray *paths = [NSMutableArray new];
  for (NSURL *url in urls) if (url.path) [paths addObject:url.path];
  if (!paths.count) return NO;
  emitter->onSidebarFileDrop(SidebarEventEmitter::OnSidebarFileDrop{
    .id = std::string(target.itemId.UTF8String),
    .pathsJson = RNSidebarJsonFromStrings(paths),
    .duplicate = (NSEvent.modifierFlags & NSEventModifierFlagCommand) != 0,
  });
  return YES;
}

- (void)toggleDisclosureOfNode:(RNSidebarNode *)node
{
  const auto eventEmitter = std::static_pointer_cast<const SidebarEventEmitter>(_eventEmitter);
  if (!eventEmitter || node.itemId.length == 0 || (node.disclosure != RNSidebarDisclosureCollapsed && node.disclosure != RNSidebarDisclosureExpanded)) return;
  eventEmitter->onSidebarExpandedChange(SidebarEventEmitter::OnSidebarExpandedChange{
    .expanded = node.disclosure == RNSidebarDisclosureCollapsed,
    .id = std::string(node.itemId.UTF8String),
  });
}

// A click anywhere on a data row with a chevron toggles it, as on a disclosure button.
- (void)rowClicked:(id)sender
{
  NSInteger row = _tableView.clickedRow;
  RNSidebarNode *node = row < 0 ? nil : [_tableView itemAtRow:row];
  if (node && !node.view) [self toggleDisclosureOfNode:node];
}

// SidebarItem rows report their own right-clicks; data rows report through the sidebar.
- (void)tableMouseDown:(NSEvent *)event
{
  const NSEventModifierFlags modifiers = NSEventModifierFlagCommand | NSEventModifierFlagShift | NSEventModifierFlagControl;
  if (event.clickCount != 1 || (event.modifierFlags & modifiers)) return;
  NSInteger row = [_tableView rowAtPoint:[_tableView convertPoint:event.locationInWindow fromView:nil]];
  RNSidebarNode *node = row < 0 ? nil : [_tableView itemAtRow:row];
  const auto eventEmitter = std::static_pointer_cast<const SidebarEventEmitter>(_eventEmitter);
  if (!eventEmitter || !node.selectable || node.group || [_tableView isRowSelected:row]) return;
  eventEmitter->onSidebarPressStart(SidebarEventEmitter::OnSidebarPressStart{
    .id = std::string(node.itemId.UTF8String),
  });
}

- (void)tableRightMouseUp:(NSEvent *)event
{
  const auto eventEmitter = std::static_pointer_cast<const SidebarEventEmitter>(_eventEmitter);
  NSInteger row = [_tableView rowAtPoint:[_tableView convertPoint:event.locationInWindow fromView:nil]];
  RNSidebarNode *node = row < 0 ? nil : [_tableView itemAtRow:row];
  NSView *cell = node ? [_tableView viewAtColumn:0 row:row makeIfNecessary:NO] : nil;
  if (!eventEmitter || !node || node.view || !cell) return;
  NSPoint locationInCell = [cell convertPoint:event.locationInWindow fromView:nil];
  if (!cell.isFlipped) locationInCell.y = NSHeight(cell.bounds) - locationInCell.y;
  CGFloat contentViewHeight = self.window.contentView.bounds.size.height;
  NSPoint locationInWindow = event.locationInWindow;
  NSEventModifierFlags modifierFlags = event.modifierFlags;
  eventEmitter->onSidebarContextMenu(SidebarEventEmitter::OnSidebarContextMenu{
    .altKey = (modifierFlags & NSEventModifierFlagOption) != 0,
    .ctrlKey = (modifierFlags & NSEventModifierFlagControl) != 0,
    .id = std::string(node.itemId.UTF8String),
    .metaKey = (modifierFlags & NSEventModifierFlagCommand) != 0,
    .pageX = locationInWindow.x,
    .pageY = contentViewHeight > 0 ? contentViewHeight - locationInWindow.y : locationInWindow.y,
    .shiftKey = (modifierFlags & NSEventModifierFlagShift) != 0,
    .x = locationInCell.x,
    .y = locationInCell.y,
  });
}

- (void)updateContextMenuTarget
{
  [_tableView enumerateAvailableRowViewsUsingBlock:^(NSTableRowView *rowView, NSInteger row) {
    if ([rowView isKindOfClass:RNSidebarRowView.class]) {
      ((RNSidebarRowView *)rowView).menuTarget = [[self itemIdAtRow:row] isEqualToString:self->_contextMenuTargetId];
    }
  }];
}

- (void)rowDoubleClicked:(id)sender
{
  NSInteger row = _tableView.clickedRow;
  const auto eventEmitter = std::static_pointer_cast<const SidebarEventEmitter>(_eventEmitter);
  if (row < 0 || !eventEmitter) {
    return;
  }

  eventEmitter->onSidebarDoubleClick(SidebarEventEmitter::OnSidebarDoubleClick{
    .id = std::string([self itemIdAtRow:row].UTF8String),
  });
}
#endif

- (void)updateProps:(Props::Shared const &)props oldProps:(Props::Shared const &)oldProps
{
  const auto &newProps = *std::static_pointer_cast<SidebarProps const>(props);
  // Fabric mounts (Insert mutations) pass a null oldProps, possibly to a view that was configured
  // before a move; with nothing to diff against, apply every prop.
  const auto previous = std::static_pointer_cast<SidebarProps const>(oldProps);

#if TARGET_OS_OSX
  if (!previous || previous->fileDropEnabled != newProps.fileDropEnabled) {
    if (newProps.fileDropEnabled) [_tableView registerForDraggedTypes:@[NSPasteboardTypeFileURL]];
    else [_tableView unregisterDraggedTypes];
  }
  _defaultRowHeight = newProps.defaultRowHeight > 0 ? newProps.defaultRowHeight : 28;
  const BOOL itemsChanged = !previous || newProps.itemsJson != previous->itemsJson;
  // Only a change of the collapsed IDs is applied, so an unchanged prop never undoes a user's toggle.
  // Compared with the last applied value rather than oldProps, which is null when a moved view is re-inserted.
  NSString *collapsedIdsJson = [NSString stringWithUTF8String:newProps.collapsedIdsJson.c_str()];
  const BOOL expansionChanged = ![collapsedIdsJson isEqualToString:_appliedCollapsedIdsJson];
  _appliedCollapsedIdsJson = collapsedIdsJson;
  const BOOL rowsChanged = itemsChanged || expansionChanged || newProps.defaultRowHeight != previous->defaultRowHeight;
  if (itemsChanged) _dataItems = [self itemsFromJson:newProps.itemsJson];
  if (expansionChanged) _collapsedIds = [NSMutableSet setWithArray:RNSidebarStringsFromJson(newProps.collapsedIdsJson)];
  _selectedIds = RNSidebarStringsFromJson(newProps.selectedIdsJson);
  _tableView.allowsMultipleSelection = newProps.allowsMultipleSelection;
  if (!newProps.contextHighlightEnabled && _contextHighlightedItem) [self setContextHighlightedItem:nil];
  NSString *contextMenuTargetId = [NSString stringWithUTF8String:newProps.contextMenuTargetId.c_str()];
  const BOOL menuTargetChanged = ![contextMenuTargetId isEqualToString:_contextMenuTargetId];
  _contextMenuTargetId = contextMenuTargetId;
  // The inset is compared with the last applied value, since oldProps is null when a moved view is re-inserted;
  // reapplying it would replace the inset AppKit has since fitted to the window and move every row.
  if (newProps.contentInsetTop != _contentInsetTop) {
    _contentInsetTop = newProps.contentInsetTop;
    _scrollView.contentInsets = NSEdgeInsetsMake(_contentInsetTop, 0, 0, 0);
    [self setNeedsLayout:YES];
  }
  if (!previous || newProps.listStyle != previous->listStyle) {
    switch (newProps.listStyle) {
      case SidebarListStyle::Plain:
        if (_tableView.style == NSTableViewStyleInset) {
          _tableView.backgroundColor = NSColor.controlBackgroundColor;
        }
        _tableView.style = NSTableViewStylePlain;
        break;
      case SidebarListStyle::Inset:
        _tableView.style = NSTableViewStyleInset;
        _tableView.backgroundColor = NSColor.clearColor;
        break;
      case SidebarListStyle::Sidebar:
        _tableView.style = NSTableViewStyleSourceList;
        break;
    }
    [self setNeedsLayout:YES];
  }
  if (menuTargetChanged && !rowsChanged) [self updateContextMenuTarget];
  if (rowsChanged) [self reloadRows];
  else if (newProps.selectedIdsJson != previous->selectedIdsJson || newProps.selectionRevision != previous->selectionRevision ||
           newProps.allowsMultipleSelection != previous->allowsMultipleSelection) [self updateSelection];
#endif

  [super updateProps:props oldProps:oldProps];
}

- (void)updateLayoutMetrics:(const LayoutMetrics &)layoutMetrics
           oldLayoutMetrics:(const LayoutMetrics &)oldLayoutMetrics
{
  [super updateLayoutMetrics:layoutMetrics oldLayoutMetrics:oldLayoutMetrics];

#if TARGET_OS_OSX
  // Mirror with the React layout direction, which can differ from the application's. The vertical scroller
  // sits on the trailing edge, which is the left in right-to-left layouts.
  const NSUserInterfaceLayoutDirection direction = RNSparkLayoutDirection(layoutMetrics);
  _scrollView.userInterfaceLayoutDirection = direction;
  const BOOL rightToLeft = direction == NSUserInterfaceLayoutDirectionRightToLeft;
  if (rightToLeft != _rightToLeft) {
    _rightToLeft = rightToLeft;
    _tableView.userInterfaceLayoutDirection = direction;
    [self reloadRows];
  }
#endif

  [self layoutSubviews];
}

- (void)layoutSubviews
{
  [super layoutSubviews];

#if TARGET_OS_OSX
  // The table keeps its column fitted to the clip view; a column as wide as the Sidebar would push the
  // source-list row insets past its trailing edge.
  _scrollView.frame = self.bounds;
  [_scrollView tile];
  [self scrollToSelectionIfNeeded];
  [self reportLayoutIfNeeded];
  [self reportRowWidthIfNeeded];
#else
  _placeholderView.frame = self.bounds;
#endif
}

- (void)prepareForRecycle
{
  [super prepareForRecycle];

#if TARGET_OS_OSX
  for (RNSidebarItem *item in _itemViews) {
    [item removeFromSuperview];
    item.sidebar = nil;
  }
  [_itemViews removeAllObjects];
  _dataItems = @[];
  _selectedIds = @[];
  [_collapsedIds removeAllObjects];
  _appliedCollapsedIdsJson = nil;
  _scrolledSelectedIds = nil;
  _contentInsetTop = 0;
  _defaultRowHeight = 28;
  _lastReportedSize = NSZeroSize;
  _lastReportedRowWidth = 0;
  _contextHighlightedItem = nil;
  _contextMenuTargetId = @"";
  _updatingSelection = NO;
  _tableView.allowsMultipleSelection = NO;
  _scrollView.contentInsets = NSEdgeInsetsZero;
  [self reloadRows];
#endif
}

+ (ComponentDescriptorProvider)componentDescriptorProvider
{
  return concreteComponentDescriptorProvider<SidebarComponentDescriptor>();
}

@end
