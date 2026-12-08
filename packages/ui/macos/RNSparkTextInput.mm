#import "RNSparkTextInput.h"
#import "RNSparkLayoutDirection.h"
#import <React/RCTConversions.h>
#import <react/renderer/components/RNSparkUISpec/ComponentDescriptors.h>
#import <react/renderer/components/RNSparkUISpec/EventEmitters.h>
#import <react/renderer/components/RNSparkUISpec/Props.h>
#import <react/renderer/components/RNSparkUISpec/RCTComponentViewHelpers.h>
using namespace facebook::react;

// React Native maxLength: an edit past the limit keeps the prefix that fits, ending on a whole character.
// Deletions always pass, and marked text passes while composing; RNSparkTrimCommit limits the committed text.
static BOOL RNSparkAllowsEdit(NSTextView *view, NSRange range, NSString *string, NSInteger maxLength) {
  if (maxLength < 0 || !string || view.hasMarkedText) return YES;
  NSInteger room = MAX(maxLength - ((NSInteger)view.string.length - (NSInteger)range.length), 0);
  if ((NSInteger)string.length <= room) return YES;
  NSUInteger fit = [string rangeOfComposedCharacterSequenceAtIndex:room].location;
  if (fit > 0) [view insertText:[string substringToIndex:fit] replacementRange:range];
  return NO;
}

// Cuts the text a composition committed past maxLength, before the caret and on whole characters.
static BOOL RNSparkTrimCommit(NSTextView *view, NSInteger maxLength) {
  NSInteger excess = (NSInteger)view.string.length - maxLength, end = (NSInteger)view.selectedRange.location;
  if (maxLength < 0 || excess <= 0 || end < excess) return NO;
  NSUInteger start = [view.string rangeOfComposedCharacterSequenceAtIndex:end - excess].location;
  [view insertText:@"" replacementRange:NSMakeRange(start, end - start)];
  return YES;
}

static const NSSize RNSparkTextViewInset = {2, 4};

// AppKit draws one line at the top of a taller field. This cell insets it by the view's padding and border, then centers it.
@interface RNSparkTextFieldCell : NSTextFieldCell
@property (nonatomic) NSEdgeInsets insets;
@end
@implementation RNSparkTextFieldCell
- (NSRect)drawingRectForBounds:(NSRect)bounds {
  static NSLayoutManager *layout = [NSLayoutManager new];
  NSRect rect = [super drawingRectForBounds:bounds];
  rect = NSMakeRect(NSMinX(rect) + _insets.left, NSMinY(rect) + _insets.top, MAX(0, NSWidth(rect) - _insets.left - _insets.right), MAX(0, NSHeight(rect) - _insets.top - _insets.bottom));
  CGFloat line = ceil([layout defaultLineHeightForFont:self.font]);
  if (NSHeight(rect) > line) rect = NSMakeRect(NSMinX(rect), NSMinY(rect) + floor((NSHeight(rect) - line) / 2), NSWidth(rect), line);
  return rect;
}
// A bezeled field edits in its drawing rect; one without a bezel edits in the frame it is given.
- (NSRect)editingRect:(NSRect)frame { return self.bezeled ? frame : [self drawingRectForBounds:frame]; }
- (void)selectWithFrame:(NSRect)frame inView:(NSView *)view editor:(NSText *)editor delegate:(id)delegate start:(NSInteger)start length:(NSInteger)length {
  [super selectWithFrame:[self editingRect:frame] inView:view editor:editor delegate:delegate start:start length:length];
}
- (void)editWithFrame:(NSRect)frame inView:(NSView *)view editor:(NSText *)editor delegate:(id)delegate event:(NSEvent *)event {
  [super editWithFrame:[self editingRect:frame] inView:view editor:editor delegate:delegate event:event];
}
@end

// NSTextField implements this field editor delegate method without declaring it.
@interface NSTextField (RNSparkFieldEditor)
- (BOOL)textView:(NSTextView *)view shouldChangeTextInRange:(NSRange)range replacementString:(NSString *)string;
@end
@interface RNSparkTextField : NSTextField
@property (nonatomic, copy) void (^didFocus)(void);
@property (nonatomic) NSInteger maxLength;
@end
@implementation RNSparkTextField
+ (Class)cellClass { return RNSparkTextFieldCell.class; }
- (BOOL)textView:(NSTextView *)view shouldChangeTextInRange:(NSRange)range replacementString:(NSString *)string {
  return [super textView:view shouldChangeTextInRange:range replacementString:string] && RNSparkAllowsEdit(view, range, string, _maxLength);
}
- (void)selectText:(id)sender {
  [super selectText:sender];
  NSText *editor = self.currentEditor;
  if (editor && self.window.firstResponder == editor && self.didFocus) self.didFocus();
}
- (BOOL)becomeFirstResponder {
  BOOL focused = [super becomeFirstResponder];
  if (focused && self.didFocus) self.didFocus();
  return focused;
}
@end

// NSTextView has no public placeholder, so an empty view draws its own in the placeholder text color.
@interface RNSparkPlaceholderTextView : NSTextView
@property (nonatomic, copy) NSString *placeholder;
@property (nonatomic, copy) void (^didFocus)(void);
@property (nonatomic) NSInteger maxLength;
@property (nonatomic) NSEdgeInsets padding;
@end
@implementation RNSparkPlaceholderTextView
- (void)setPlaceholder:(NSString *)placeholder { _placeholder = [placeholder copy]; self.needsDisplay = YES; }
// The text container's inset is symmetric, so the origin carries the leading and top padding.
- (void)setPadding:(NSEdgeInsets)padding {
  _padding = padding;
  self.textContainerInset = NSMakeSize(RNSparkTextViewInset.width + (padding.left + padding.right) / 2, RNSparkTextViewInset.height + (padding.top + padding.bottom) / 2);
  self.needsDisplay = YES;
}
- (NSPoint)textContainerOrigin { return NSMakePoint(RNSparkTextViewInset.width + _padding.left, RNSparkTextViewInset.height + _padding.top); }
- (BOOL)shouldChangeTextInRange:(NSRange)range replacementString:(NSString *)string {
  return [super shouldChangeTextInRange:range replacementString:string] && RNSparkAllowsEdit(self, range, string, _maxLength);
}
- (void)drawRect:(NSRect)dirtyRect {
  [super drawRect:dirtyRect];
  if (self.string.length > 0 || _placeholder.length == 0) return;
  NSMutableParagraphStyle *paragraph = [NSMutableParagraphStyle new];
  paragraph.alignment = self.alignment;
  paragraph.baseWritingDirection = self.baseWritingDirection;
  CGFloat padding = self.textContainer.lineFragmentPadding;
  NSPoint origin = self.textContainerOrigin;
  NSRect rect = NSMakeRect(origin.x + padding, origin.y, NSWidth(self.bounds) - 2 * (self.textContainerInset.width + padding), NSHeight(self.bounds) - 2 * self.textContainerInset.height);
  [_placeholder drawInRect:rect withAttributes:@{ NSFontAttributeName: self.font ?: [NSFont systemFontOfSize:NSFont.systemFontSize], NSForegroundColorAttributeName: NSColor.placeholderTextColor, NSParagraphStyleAttributeName: paragraph }];
}
- (BOOL)becomeFirstResponder {
  self.needsDisplay = YES;
  BOOL focused = [super becomeFirstResponder];
  if (focused && self.didFocus) self.didFocus();
  return focused;
}
@end

@interface RNSparkTextInput () <RCTSparkTextInputViewProtocol>
@end

@implementation RNSparkTextInput {
  RNSparkTextField *_field;
  NSScrollView *_scrollView;
  RNSparkPlaceholderTextView *_textView;
  NSUndoManager *_undoManager;
  BOOL _initialized;
  BOOL _multiline;
  BOOL _focused;
  BOOL _handlesSubmit;
  BOOL _autoFocus;
  NSUInteger _committedLength;
  NSRange _selectionOnBlur;
  int _eventCount;
}
- (instancetype)init {
  if (self = [super init]) {
    _props = std::make_shared<const SparkTextInputProps>();
    _selectionOnBlur = NSMakeRange(NSNotFound, 0);
    _field = [RNSparkTextField textFieldWithString:@""];
    _field.delegate = self;
    _field.bezelStyle = NSTextFieldRoundedBezel;
    _field.cell.scrollable = YES;
    _field.cell.wraps = NO;
    _field.cell.usesSingleLineMode = YES;
    _scrollView = [NSScrollView new];
    _scrollView.borderType = NSBezelBorder;
    _scrollView.hasVerticalScroller = YES;
    _scrollView.autohidesScrollers = YES;
    _textView = [[RNSparkPlaceholderTextView alloc] initWithFrame:NSZeroRect];
    _textView.delegate = self;
    __weak RNSparkTextInput *weakSelf = self;
    _field.didFocus = _textView.didFocus = ^{ [weakSelf updateFocus:YES]; };
    _textView.richText = NO;
    _textView.allowsUndo = YES;
    _textView.font = [NSFont systemFontOfSize:NSFont.systemFontSize];
    _textView.padding = NSEdgeInsetsZero;
    _textView.minSize = NSZeroSize;
    _textView.maxSize = NSMakeSize(CGFLOAT_MAX, CGFLOAT_MAX);
    _textView.textContainer.containerSize = NSMakeSize(0, CGFLOAT_MAX);
    _textView.verticallyResizable = YES;
    _textView.horizontallyResizable = NO;
    _textView.autoresizingMask = NSViewWidthSizable;
    _textView.textContainer.widthTracksTextView = YES;
    _textView.automaticQuoteSubstitutionEnabled = NO;
    _textView.automaticDashSubstitutionEnabled = NO;
    _scrollView.documentView = _textView;
    _field.maxLength = _textView.maxLength = -1;
    _undoManager = [NSUndoManager new];
    [self addSubview:_field];
  }
  return self;
}
- (BOOL)isFlipped { return YES; }
- (NSString *)currentText { return _multiline ? _textView.string : _field.stringValue; }
- (void)setCurrentText:(NSString *)text {
  _committedLength = text.length;
  // The view keeps its own undo stack, cleared here: typing records hold ranges in the replaced text.
  if (_multiline) { _textView.string = text; [_undoManager removeAllActions]; _textView.needsDisplay = YES; }
  else {
    _selectionOnBlur = NSMakeRange(NSNotFound, 0);
    _field.stringValue = text;
  }
}
- (void)updateFocus:(BOOL)focused {
  if (_focused == focused) return;
  _focused = focused;
  const auto emitter = std::static_pointer_cast<const SparkTextInputEventEmitter>(_eventEmitter);
  if (!emitter) return;
  if (focused) emitter->onInputFocus({});
  else emitter->onInputBlur({});
}
- (void)controlTextDidEndEditing:(NSNotification *)notification {
  NSText *editor = notification.userInfo[@"NSFieldEditor"];
  if (_focused && editor) _selectionOnBlur = editor.selectedRange;
  [self updateFocus:NO];
}
- (void)textDidEndEditing:(NSNotification *)notification { [self updateFocus:NO]; }
- (BOOL)control:(NSControl *)control textView:(NSTextView *)editor doCommandBySelector:(SEL)command {
  if (!_handlesSubmit || _multiline || !_field.enabled || command != @selector(insertNewline:) || editor.hasMarkedText) return NO;
  const auto emitter = std::static_pointer_cast<const SparkTextInputEventEmitter>(_eventEmitter);
  if (!emitter) return NO;
  emitter->onSparkTextInputSubmit({});
  return YES;
}
- (void)handleCommand:(const NSString *)commandName args:(const NSArray *)args {
  RCTSparkTextInputHandleCommand(self, commandName, args);
}
- (BOOL)hasInputFocus {
  NSResponder *responder = self.window.firstResponder;
  return responder && (_multiline ? responder == _textView : responder == _field || responder == _field.currentEditor);
}
- (void)focus {
  if (!_field.enabled || self.hasInputFocus) return;
  [self.window makeFirstResponder:_multiline ? (NSView *)_textView : _field];
  if (!_multiline && _selectionOnBlur.location != NSNotFound) {
    _field.currentEditor.selectedRange = _selectionOnBlur;
  }
}
- (void)blur {
  if (self.hasInputFocus) [self.window makeFirstResponder:nil];
}
- (void)autoFocusIfReady {
  if (!_autoFocus || !self.window) return;
  _autoFocus = NO;
  [self focus];
}
- (void)viewDidMoveToWindow {
  [super viewDidMoveToWindow];
  [self autoFocusIfReady];
}
- (void)textChanged {
  if (_multiline ? !_textView.editable : !_field.enabled) return;
  // Text that grew with no marked text left was typed or committed; only a commit can pass maxLength.
  NSTextView *editor = _multiline ? _textView : (NSTextView *)_field.currentEditor;
  if (!editor.hasMarkedText) {
    BOOL grew = editor.string.length > _committedLength;
    _committedLength = editor.string.length;
    if (grew && RNSparkTrimCommit(editor, _field.maxLength)) return;
  }
  ++_eventCount;
  const auto emitter = std::static_pointer_cast<const SparkTextInputEventEmitter>(_eventEmitter);
  if (emitter) emitter->onTextChange({ .text = self.currentText.UTF8String ?: "", .eventCount = _eventCount });
}
- (void)controlTextDidChange:(NSNotification *)notification { [self textChanged]; }
- (void)textDidChange:(NSNotification *)notification { [self textChanged]; }
- (NSUndoManager *)undoManagerForTextView:(NSTextView *)view { return _undoManager; }
// Switching between one line and several keeps the text and swaps the AppKit view.
- (void)setMultiline:(BOOL)multiline {
  if (multiline == _multiline) return;
  NSString *text = self.currentText;
  [_field abortEditing];
  if (_textView.window.firstResponder == _textView) [_textView.window makeFirstResponder:nil];
  [self updateFocus:NO];
  _multiline = multiline;
  [(multiline ? (NSView *)_field : _scrollView) removeFromSuperview];
  [self addSubview:multiline ? (NSView *)_scrollView : _field];
  [self setCurrentText:text];
  [self layoutSubviews];
}
- (void)updateProps:(Props::Shared const &)props oldProps:(Props::Shared const &)oldProps {
  const auto &value = *std::static_pointer_cast<const SparkTextInputProps>(props);
  [self setMultiline:value.multiline];
  _handlesSubmit = value.handlesSubmit;
  const NSFocusRingType focusRingType = value.showFocusRing ? NSFocusRingTypeDefault : NSFocusRingTypeNone;
  if (_field.focusRingType != focusRingType) _field.focusRingType = focusRingType;
  if (!_initialized) { [self setCurrentText:[NSString stringWithUTF8String:value.defaultText.c_str()]]; _autoFocus = value.autoFocus; _initialized = YES; }
  // Borderless leaves the view's own background and border, from style, as the only chrome.
  const BOOL bezeled = value.variant == SparkTextInputVariant::Default;
  if (_field.bezeled != bezeled) {
    _field.bezeled = bezeled;
    _scrollView.borderType = bezeled ? NSBezelBorder : NSNoBorder;
    _scrollView.drawsBackground = _textView.drawsBackground = bezeled;
  }
  _field.maxLength = _textView.maxLength = value.maxLength;
  NSFont *font = [NSFont systemFontOfSize:value.fontSize > 0 ? value.fontSize : NSFont.systemFontSize];
  if (![_field.font isEqual:font]) _field.font = _textView.font = font;
  if (value.controlled && value.eventCount >= _eventCount) {
    NSString *text = [NSString stringWithUTF8String:value.text.c_str()];
    if (![self.currentText isEqualToString:text]) [self setCurrentText:text];
  }
  NSString *placeholder = [NSString stringWithUTF8String:value.placeholder.c_str()];
  if (![(_field.placeholderString ?: @"") isEqualToString:placeholder]) {
    _field.placeholderString = placeholder.length ? placeholder : nil;
  }
  if (![_textView.placeholder isEqualToString:placeholder]) _textView.placeholder = placeholder;
  if (_field.enabled == value.disabled) {
    if (value.disabled) [self blur];
    _field.enabled = !value.disabled;
    _textView.editable = !value.disabled;
  }
  NSColor *color = value.disabled ? NSColor.disabledControlTextColor : RCTUIColorFromSharedColor(value.color);
  _field.textColor = color ?: NSColor.controlTextColor;
  _textView.textColor = color ?: NSColor.textColor;
  NSView *control = _multiline ? (NSView *)_textView : _field;
  _field.accessibilityIdentifier = _textView.accessibilityIdentifier = nil;
  _field.accessibilityLabel = _textView.accessibilityLabel = nil;
  control.accessibilityIdentifier = [NSString stringWithUTF8String:value.testId.c_str()];
  control.accessibilityLabel = [NSString stringWithUTF8String:value.accessibilityLabel.c_str()];
  _textView.accessibilityPlaceholderValue = placeholder.length ? placeholder : nil;
  [super updateProps:props oldProps:oldProps];
  [self autoFocusIfReady];
}
- (void)layoutSubviews {
  [super layoutSubviews];
  _field.frame = self.bounds;
  _scrollView.frame = self.bounds;
  _textView.frame = NSMakeRect(0, 0, _scrollView.contentSize.width, MAX(NSHeight(_textView.frame), _scrollView.contentSize.height));
}
- (void)updateLayoutMetrics:(const LayoutMetrics &)layoutMetrics oldLayoutMetrics:(const LayoutMetrics &)oldLayoutMetrics {
  [super updateLayoutMetrics:layoutMetrics oldLayoutMetrics:oldLayoutMetrics];
  // Padding and border widths inset the text, as in React Native's TextInput.
  const auto insets = layoutMetrics.contentInsets;
  ((RNSparkTextFieldCell *)_field.cell).insets = NSEdgeInsetsMake(insets.top, insets.left, insets.bottom, insets.right);
  _field.needsDisplay = YES;
  _textView.padding = NSEdgeInsetsMake(insets.top, insets.left, insets.bottom, insets.right);
  NSUserInterfaceLayoutDirection direction = RNSparkLayoutDirection(layoutMetrics);
  _field.alignment = _textView.alignment = RNSparkLeadingTextAlignment(direction);
  _field.userInterfaceLayoutDirection = _textView.userInterfaceLayoutDirection = direction;
  _textView.baseWritingDirection = direction == NSUserInterfaceLayoutDirectionRightToLeft ? NSWritingDirectionRightToLeft : NSWritingDirectionLeftToRight;
  [self layoutSubviews];
}
- (void)prepareForRecycle {
  _focused = NO;
  _handlesSubmit = NO;
  _autoFocus = NO;
  _selectionOnBlur = NSMakeRange(NSNotFound, 0);
  [_field abortEditing];
  _field.focusRingType = NSFocusRingTypeDefault;
  [self setMultiline:NO];
  [super prepareForRecycle];
  _initialized = NO; _eventCount = 0; _field.enabled = YES; _field.stringValue = @""; _field.placeholderString = nil; _field.accessibilityIdentifier = nil; _field.accessibilityLabel = nil;
  _textView.string = @""; [_undoManager removeAllActions]; _textView.placeholder = nil; _textView.editable = YES; _textView.accessibilityIdentifier = nil; _textView.accessibilityLabel = nil;
}
+ (ComponentDescriptorProvider)componentDescriptorProvider { return concreteComponentDescriptorProvider<SparkTextInputComponentDescriptor>(); }
@end
