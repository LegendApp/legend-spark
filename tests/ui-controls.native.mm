// Drives the real, separately compiled AppKit controls against a stand-in Fabric base class
// and codegen types in tests/ui-controls-headers. Compiled and run by tests/ui-controls-native.test.ts.
#import "RNSparkButton.h"
#import "RNSparkTextInput.h"
#import "native-select/RNNativeSegmentedControl.h"
#import "native-select/RNNativeSelect.h"
#import "progress/RNSparkProgressIndicator.h"
#import "radio-group/RNSparkRadioGroup.h"
#import "sf-symbol/RNSFSymbol.h"
#import "text-input-search/RNTextInputSearch.h"
#import <react/renderer/components/RNSparkUISpec/RCTComponentViewHelpers.h>
#include <cassert>
#include <memory>
#include <string>
#include <vector>
using namespace facebook::react;
@implementation RCTViewComponentView
- (void)updateProps:(Props::Shared const &)props oldProps:(Props::Shared const &)oldProps { _props = props; }
- (void)updateLayoutMetrics:(const LayoutMetrics &)metrics oldLayoutMetrics:(const LayoutMetrics &)old {}
- (void)updateEventEmitter:(EventEmitter::Shared const &)emitter { _eventEmitter = emitter; }
- (void)layoutSubviews {}
- (void)prepareForRecycle {}
@end
@interface RNSparkTextInput (Testing) <RCTSparkTextInputViewProtocol>
- (void)handleCommand:(const NSString *)commandName args:(const NSArray *)args;
@end
@interface RNTextInputSearch (Testing) <NSSearchFieldDelegate>
@end
@interface SparkMarkedTextView : NSTextView @end
@implementation SparkMarkedTextView
- (BOOL)hasMarkedText { return YES; }
@end
static void Update(RNSparkTextInput *view, std::shared_ptr<SparkTextInputProps> props) { [view updateProps:props oldProps:view->_props]; }
// maxLength, as in React Native: an edit cannot leave the text longer than maxLength, or than it was before the edit,
// and keeps the whole characters of its insertion that fit. Deleting always works, marked text is limited only once
// committed, and undo and redo restore each step. Every case runs single-line and multiline and checks the emitted text.
static void TestMaxLength(NSWindow *window) {
  for (bool multiline : {false, true}) {
    RNSparkTextInput *input, *other; NSTextField *plain; NSTextView *editor; std::shared_ptr<SparkTextInputProps> props;
    const auto text = [&] { return multiline ? editor.string : ((NSTextField *)[input valueForKey:@"field"]).stringValue; };
    const auto check = [&](bool ok, NSString *want, const char *what) {
      if (ok) return;
      fprintf(stderr, "maxLength %s: %s: text [%s], want [%s], emitted [%s]\n", multiline ? "multiline" : "single-line", what,
        text().UTF8String, want.UTF8String, changes.empty() ? "" : changes.back().text.c_str());
      abort();
    };
    // Expects the text, and that the step emitted it (or emitted nothing when `emits` is false).
    const auto expect = [&](NSString *want, bool emits, const char *what) {
      check([text() isEqualToString:want] && !editor.hasMarkedText, want, what);
      check(emits ? !changes.empty() && changes.back().text == want.UTF8String : changes.empty(), want, what);
      changes.clear();
    };
    const auto make = [&](NSString *initial, int maxLength, NSUInteger caret) {
      input = [RNSparkTextInput new]; input->_eventEmitter = std::make_shared<SparkTextInputEventEmitter>();
      props = std::make_shared<SparkTextInputProps>(); props->defaultText = initial.UTF8String; props->multiline = multiline; props->maxLength = maxLength;
      [input updateProps:props oldProps:nullptr];
      // Beside it, another single-line Spark input and a plain AppKit field to move focus to.
      other = [RNSparkTextInput new]; other->_eventEmitter = std::make_shared<SparkTextInputEventEmitter>();
      [other updateProps:std::make_shared<SparkTextInputProps>() oldProps:nullptr];
      plain = [NSTextField textFieldWithString:@""];
      NSView *root = [[NSView alloc] initWithFrame:NSMakeRect(0, 0, 400, 300)]; window.contentView = root;
      for (NSView *view in @[input, other, plain]) [root addSubview:view];
      input.frame = NSMakeRect(0, 0, 240, 80); other.frame = NSMakeRect(0, 120, 240, 22); plain.frame = NSMakeRect(0, 200, 240, 22);
      [input layoutSubviews]; [other layoutSubviews]; [input focus];
      editor = multiline ? [input valueForKey:@"textView"] : (NSTextView *)((NSTextField *)[input valueForKey:@"field"]).currentEditor;
      [editor.undoManager removeAllActions];
      editor.selectedRange = NSMakeRange(caret, 0); changes.clear();
    };
    // One user action, which like an event gets its own undo group, closed by a run loop turn. Typing coalesces as it does from the keyboard.
    const auto step = [&](void (^action)(void)) {
      action(); [NSRunLoop.mainRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.001]];
    };
    const auto type = [&](NSString *string) { step(^{ [editor insertText:string replacementRange:editor.selectedRange]; }); };
    const auto paste = [&](NSString *string) {
      NSPasteboard *pasteboard = [NSPasteboard pasteboardWithUniqueName]; [pasteboard clearContents]; [pasteboard setString:string forType:NSPasteboardTypeString];
      step(^{ [editor readSelectionFromPasteboard:pasteboard type:NSPasteboardTypeString]; });
      [pasteboard releaseGlobally];
    };
    const auto mark = [&] {
      for (NSString *marked in @[@"n", @"ni", @"nih", @"niha"]) [editor setMarkedText:marked selectedRange:NSMakeRange(marked.length, 0) replacementRange:NSMakeRange(NSNotFound, 0)];
      check(editor.hasMarkedText && [text() containsString:@"niha"], @"niha", "marked text is not limited");
    };
    const auto commit = [&](NSString *string) { step(^{ [editor insertText:string replacementRange:NSMakeRange(NSNotFound, 0)]; }); };
    // AppKit's typing undo posts no change notification in this window, which never becomes key, so undo and redo check the text only.
    const auto perform = [&](NSUndoManager *undoManager, SEL action, const char *what) {
      @try { [undoManager performSelector:action]; }
      @catch (NSException *exception) { fprintf(stderr, "maxLength %s: %s: %s\n", multiline ? "multiline" : "single-line", what, exception.reason.UTF8String); abort(); }
    };
    const auto undo = [&](NSString *want, const char *what) { perform(editor.undoManager, @selector(undo), what); check([text() isEqualToString:want], want, what); changes.clear(); };
    const auto redo = [&](NSString *want, const char *what) { perform(editor.undoManager, @selector(redo), what); check([text() isEqualToString:want], want, what); changes.clear(); };
    // Once editing ends, Undo in the field that has focus neither throws nor reaches the old text, and keeps working there.
    const auto turn = [] { [NSRunLoop.mainRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.001]]; };
    const auto undoElsewhere = [&](NSView *target, NSString *want, const char *what) {
      [window makeFirstResponder:target]; turn();
      NSTextView *targetEditor = (NSTextView *)window.firstResponder;
      NSUndoManager *undoManager = targetEditor.undoManager;
      for (int i = 0; i < 4 && undoManager.canUndo; i++) perform(undoManager, @selector(undo), what);
      check([text() isEqualToString:want], want, what);
      [targetEditor insertText:@"Z" replacementRange:targetEditor.selectedRange]; turn();
      perform(undoManager, @selector(undo), what);
      check(targetEditor.string.length == 0, @"", what);
      [window makeFirstResponder:nil];
    };

    // Typing stops at the limit; an emoji that does not fit is dropped whole.
    make(@"abcd", 5, 4);
    type(@"e"); expect(@"abcde", true, "typing up to the limit");
    type(@"f"); expect(@"abcde", false, "typing at the limit");
    make(@"abcd", 5, 4);
    type(@"\U0001F600x"); expect(@"abcd", false, "an emoji that does not fit");
    // Other AppKit edits (drag, spelling, transpose) are rejected whole when they do not fit, and typing continues.
    check(![editor shouldChangeTextInRange:NSMakeRange(4, 0) replacementString:@"xy"], @"abcd", "another edit past the limit");
    type(@"e"); expect(@"abcde", true, "typing after a rejected edit");
    // Pasting keeps the part that fits, as one undoable edit.
    make(@"abc", 5, 3);
    paste(@"12345"); expect(@"abc12", true, "paste past the limit");
    undo(@"abc", "undo the cut paste");
    redo(@"abc12", "redo the cut paste");
    // Replacing a selection and inserting mid-text count the text the edit keeps.
    make(@"abcde", 5, 0); editor.selectedRange = NSMakeRange(1, 2);
    type(@"XYZ"); expect(@"aXYde", true, "selection replaced past the limit");
    undo(@"abcde", "undo the cut replacement");
    make(@"abcd", 5, 2);
    type(@"XY"); expect(@"abXcd", true, "mid-text insertion");
    // Text already over a lowered maxLength keeps its length: no growth, deletions and shorter replacements pass.
    make(@"Hello world", 5, 11);
    type(@"!"); expect(@"Hello world", false, "typing over the limit");
    step(^{ [editor deleteBackward:nil]; }); expect(@"Hello worl", true, "deleting over the limit");
    editor.selectedRange = NSMakeRange(6, 4);
    type(@"abcdefg"); expect(@"Hello abcd", true, "replacing over the limit keeps the length");
    editor.selectedRange = NSMakeRange(0, 0);
    type(@"x"); expect(@"Hello abcd", false, "inserting at the start over the limit");
    undo(@"Hello worl", "undo the replacement over the limit");
    // An IME commit is limited like typing; the marked text before it is not.
    make(@"abc", 5, 3);
    mark(); commit(@"你"); expect(@"abc你", true, "a commit that fits");
    undo(@"abc", "undo the commit");
    make(@"abc", 5, 3);
    mark(); commit(@"你好吗"); expect(@"abc你好", true, "a commit past the limit");
    undo(@"abc", "undo the cut commit");
    redo(@"abc你好", "redo the cut commit");
    make(@"abc", 4, 3);
    mark(); commit(@"\U0001F600"); expect(@"abc", false, "a commit whose emoji does not fit");
    make(@"abcde", 5, 5);
    mark(); commit(@"你"); expect(@"abcde", false, "a commit at the limit");
    make(@"Hello world", 5, 11);
    mark(); commit(@"你"); expect(@"Hello world", false, "a commit at the end over the limit");
    make(@"Hello world", 5, 0);
    mark(); commit(@"你"); expect(@"Hello world", false, "a commit at the start over the limit");
    // Cancelling a composition past the limit leaves the text as it was.
    make(@"abcd", 5, 4);
    mark(); step(^{ [editor setMarkedText:@"" selectedRange:NSMakeRange(0, 0) replacementRange:NSMakeRange(NSNotFound, 0)]; [editor unmarkText]; });
    expect(@"abcd", false, "a cancelled composition");
    type(@"e"); expect(@"abcde", true, "typing after a cancelled composition");
    // A controlled value that arrives mid-composition replaces the text without echoing it back.
    make(@"abcd", 6, 4);
    props = std::make_shared<SparkTextInputProps>(*props); props->controlled = true; props->text = "abcd"; Update(input, props);
    mark(); props = std::make_shared<SparkTextInputProps>(*props); props->text = "xy"; Update(input, props);
    expect(@"xy", false, "a controlled value mid-composition");
    editor.selectedRange = NSMakeRange(2, 0); type(@"12345"); expect(@"xy1234", true, "typing after a controlled value");
    // A paste cut to fit is one undo step, separate from the typing before it.
    make(@"x", 5, 1);
    type(@"a"); type(@"b"); expect(@"xab", true, "typing before a paste");
    paste(@"12345"); expect(@"xab12", true, "paste after typing");
    undo(@"xab", "undo the cut paste keeps the typing");
    undo(@"x", "undo the typing");
    redo(@"xab", "redo the typing");
    redo(@"xab12", "redo the cut paste");
    // Losing focus mid-composition commits the marked text under the limit. A single-line field commits as editing ends;
    // a text view leaves it to the input method, which commits asynchronously, so the test calls unmarkText itself.
    make(@"abcd", 5, 4);
    mark(); step(^{ [window makeFirstResponder:nil]; [editor unmarkText]; }); expect(@"abcdn", true, "a composition ended by focus loss");
    // Typing undo does not outlive editing: focus moves to another Spark field or a plain field, or the input is recycled or unmounted.
    make(@"", -1, 0); type(@"ab"); undoElsewhere(((NSTextField *)[other valueForKey:@"field"]), @"ab", "undo in another Spark field");
    make(@"", -1, 0); type(@"ab"); undoElsewhere(plain, @"ab", "undo in a plain field");
    make(@"", -1, 0); type(@"ab"); [input prepareForRecycle]; undoElsewhere(plain, @"", "undo after recycling a focused input");
    make(@"", -1, 0); type(@"ab"); [input removeFromSuperview]; undoElsewhere(plain, @"ab", "undo after unmounting a focused input");
    // A composition that focus loss commits registers its undo in the same event that ends editing. (A text view leaves it marked.)
    const auto markThenLeave = [&] {
      make(@"", -1, 0); type(@"ab");
      [editor setMarkedText:@"n" selectedRange:NSMakeRange(1, 0) replacementRange:NSMakeRange(NSNotFound, 0)]; turn();
    };
    markThenLeave(); undoElsewhere(plain, @"abn", "undo in a plain field after a commit on focus loss");
    // Recycling mid-composition commits the marked text: nothing may reach the window's undo manager or the next owner.
    markThenLeave();
    {
      const auto emitted = changes.size();
      [input prepareForRecycle]; turn();
      check(!window.undoManager.canUndo, @"", "undo left on the window after recycling mid-composition");
      check(changes.size() == emitted, @"", "recycling mid-composition emitted a change");
    }
    // The app then changes the value while the input is unfocused; focus returns and Undo neither throws nor edits the new text.
    for (NSString *value in @[@"", @"xyzxyzxyz"]) {
      markThenLeave(); [window makeFirstResponder:plain]; turn();
      props = std::make_shared<SparkTextInputProps>(*props); props->controlled = true; props->text = value.UTF8String; props->eventCount = 1000; Update(input, props);
      [input focus]; turn();
      editor = multiline ? editor : (NSTextView *)((NSTextField *)[input valueForKey:@"field"]).currentEditor;
      NSUndoManager *undoManager = editor.undoManager;
      for (int i = 0; i < 4 && undoManager.canUndo; i++) perform(undoManager, @selector(undo), "undo after the value changed while unfocused");
      check([text() isEqualToString:value], value, "undo after the value changed while unfocused");
      type(@"Q"); perform(undoManager, @selector(undo), "undo typing after the value changed while unfocused");
      check([text() isEqualToString:value], value, "undo typing after the value changed while unfocused");
    }
    [input blur];
  }
}
int main() { @autoreleasepool {
  [NSApplication sharedApplication];
  RNSparkTextInput *view = [RNSparkTextInput new];
  view->_eventEmitter = std::make_shared<SparkTextInputEventEmitter>();
  NSTextField *field = [view valueForKey:@"field"];
  auto props = std::make_shared<SparkTextInputProps>(); props->controlled = true; props->text = "original"; props->defaultText = "ignored";
  props->testId = "input"; props->accessibilityLabel = "Document title";
  [view updateProps:props oldProps:nullptr]; assert([field.stringValue isEqual:@"original"]); assert([field.accessibilityLabel isEqual:@"Document title"]);
  field.stringValue = @"edit"; [view controlTextDidChange:[NSNotification notificationWithName:NSControlTextDidChangeNotification object:field]];
  assert(changes.size() == 1 && changes[0].text == "edit" && changes[0].eventCount == 1);
  // A queued render from before the keystroke must not overwrite it.
  Update(view, props); assert([field.stringValue isEqual:@"edit"]);
  props = std::make_shared<SparkTextInputProps>(*props); props->eventCount = 1;
  Update(view, props); assert([field.stringValue isEqual:@"original"]);
  props->disabled = true; Update(view, props); assert(!field.enabled);
  [view controlTextDidChange:[NSNotification notificationWithName:NSControlTextDidChangeNotification object:field]]; assert(changes.size() == 1);
  [view prepareForRecycle];
  props = std::make_shared<SparkTextInputProps>(); props->defaultText = "initial";
  [view updateProps:props oldProps:nullptr]; assert([field.stringValue isEqual:@"initial"]); assert(field.enabled);
  field.stringValue = @"typed"; [view controlTextDidChange:[NSNotification notificationWithName:NSControlTextDidChangeNotification object:field]];
  assert(changes.back().eventCount == 1);
  props->defaultText = "changed default"; Update(view, props); assert([field.stringValue isEqual:@"typed"]);
  // A placeholder shows in the field; multiline swaps in a scrolling NSTextView that keeps the text, placeholder and events.
  props = std::make_shared<SparkTextInputProps>(*props); props->placeholder = "Summary"; Update(view, props);
  assert([field.placeholderString isEqual:@"Summary"]);
  props = std::make_shared<SparkTextInputProps>(*props); props->multiline = true; props->accessibilityLabel = "Message"; Update(view, props);
  NSTextView *textView = [view valueForKey:@"textView"];
  assert(field.superview == nil && textView.enclosingScrollView.superview == view && [textView.string isEqual:@"typed"]);
  assert([[textView valueForKey:@"placeholder"] isEqual:@"Summary"] && [textView.accessibilityLabel isEqual:@"Message"]);
  [textView insertText:@"\nline two" replacementRange:NSMakeRange(textView.string.length, 0)];
  assert(changes.back().text == "typed\nline two" && changes.back().eventCount == 2);
  props = std::make_shared<SparkTextInputProps>(*props); props->controlled = true; props->text = "a\nb"; props->eventCount = 2; Update(view, props);
  assert([textView.string isEqual:@"a\nb"]);
  // Typed lines past the 80 pt frame grow the text view inside its scroll view, so the caret's line can scroll into view.
  view.frame = NSMakeRect(0, 0, 240, 80); [view layoutSubviews];
  NSUndoManager *windowUndo = [NSUndoManager new];
  for (int line = 0; line < 12; line++) [textView insertText:@"\nmore" replacementRange:NSMakeRange(textView.string.length, 0)];
  assert(NSHeight(textView.frame) > 150 && NSWidth(textView.frame) > 200);
  // A controlled replacement clears the view's typing undo, so ⌘Z cannot replay ranges from the old text.
  assert(textView.undoManager != nil && textView.undoManager != windowUndo);
  props = std::make_shared<SparkTextInputProps>(*props); props->text = "x"; props->eventCount = changes.back().eventCount; Update(view, props);
  assert([textView.string isEqual:@"x"] && !textView.undoManager.canUndo);
  props = std::make_shared<SparkTextInputProps>(*props); props->disabled = true; Update(view, props); assert(!textView.editable);
  props = std::make_shared<SparkTextInputProps>(*props); props->disabled = false; props->multiline = false; Update(view, props);
  assert(textView.enclosingScrollView.superview == nil && field.superview == view && [field.stringValue isEqual:@"x"]);
  assert(field.bezelStyle == NSTextFieldRoundedBezel && field.cell.isScrollable && !field.cell.wraps);
  NSTextView *editor = [NSTextView new];
  assert(![view control:field textView:editor doCommandBySelector:@selector(insertNewline:)]);
  props->handlesSubmit = true; Update(view, props);
  assert(![view control:field textView:editor doCommandBySelector:@selector(insertTab:)]);
  assert(![view control:field textView:[SparkMarkedTextView new] doCommandBySelector:@selector(insertNewline:)]);
  assert([view control:field textView:editor doCommandBySelector:@selector(insertNewline:)]);
  assert(inputSubmits == 1);
  props->multiline = true; Update(view, props);
  assert(![view control:field textView:editor doCommandBySelector:@selector(insertNewline:)]);
  [view prepareForRecycle];
  assert(![view control:field textView:editor doCommandBySelector:@selector(insertNewline:)]);

  NSWindow *inputWindow = [[NSWindow alloc] initWithContentRect:NSMakeRect(0, 0, 240, 80)
    styleMask:NSWindowStyleMaskTitled backing:NSBackingStoreBuffered defer:NO];
  inputWindow.contentView = view;
  props = std::make_shared<SparkTextInputProps>(); props->controlled = true; props->text = "draft"; props->handlesSubmit = true;
  props->placeholder = "Title"; Update(view, props);
  [view handleCommand:@"focus" args:@[]];
  NSTextView *fieldEditor = (NSTextView *)field.currentEditor;
  assert(fieldEditor && inputWindow.firstResponder == fieldEditor && inputFocuses == 1);
  fieldEditor.selectedRange = NSMakeRange(1, 3);
  assert(field.focusRingType == NSFocusRingTypeDefault);
  props = std::make_shared<SparkTextInputProps>(*props);
  props->showFocusRing = false;
  Update(view, props);
  assert(field.focusRingType == NSFocusRingTypeNone && "single-line focus ring suppression");
  assert(inputWindow.firstResponder == fieldEditor);
  assert(NSEqualRanges(fieldEditor.selectedRange, NSMakeRange(1, 3)));
  [view focus];
  Update(view, props);
  assert(NSEqualRanges(fieldEditor.selectedRange, NSMakeRange(1, 3)) && inputFocuses == 1 && inputBlurs == 0);
  [view handleCommand:@"blur" args:@[]];
  assert(inputWindow.firstResponder != fieldEditor && inputBlurs == 1);
  [view handleCommand:@"focus" args:@[]];
  assert(inputWindow.firstResponder == fieldEditor && inputFocuses == 2);
  assert(NSEqualRanges(fieldEditor.selectedRange, NSMakeRange(1, 3)));
  assert([view control:field textView:fieldEditor doCommandBySelector:@selector(insertNewline:)]);
  props = std::make_shared<SparkTextInputProps>(*props); props->text = ""; Update(view, props);
  assert([fieldEditor.string isEqual:@""] && inputWindow.firstResponder == fieldEditor && inputBlurs == 1);
  props = std::make_shared<SparkTextInputProps>(*props);
  props->showFocusRing = true;
  Update(view, props);
  assert(field.focusRingType == NSFocusRingTypeDefault);
  [view blur];

  NSView *container = [NSView new];
  inputWindow.contentView = container;
  [container addSubview:view];
  NSTextField *otherField = [NSTextField textFieldWithString:@"editor"];
  [container addSubview:otherField];
  [view focus];
  assert([inputWindow makeFirstResponder:otherField]);
  NSResponder *otherResponder = inputWindow.firstResponder;
  [view blur];
  assert(inputWindow.firstResponder == otherResponder && inputBlurs == 3);
  // AppKit's selectText: can start the actual field editor without becomeFirstResponder on the field.
  [inputWindow makeFirstResponder:nil];
  props = std::make_shared<SparkTextInputProps>(*props); props->text = "selected draft"; Update(view, props);
  const auto focusesBeforeDirectSelection = inputFocuses;
  [field selectText:nil];
  NSTextView *selectedEditor = (NSTextView *)field.currentEditor;
  assert(selectedEditor && inputWindow.firstResponder == selectedEditor);
  assert(inputFocuses == focusesBeforeDirectSelection + 1 && "selectText must signal focus");
  selectedEditor.selectedRange = NSMakeRange(2, 4);
  [view blur];
  assert(inputBlurs == 4);
  [view focus];
  assert(inputWindow.firstResponder == selectedEditor);
  assert(NSEqualRanges(selectedEditor.selectedRange, NSMakeRange(2, 4)));
  [view blur];
  // A multiline view focused and blurred without typing still reports both, and can focus again.
  props = std::make_shared<SparkTextInputProps>(*props); props->multiline = true; Update(view, props);
  const auto multilineFocuses = inputFocuses, multilineBlurs = inputBlurs;
  [view focus];
  assert(inputFocuses == multilineFocuses + 1 && "multiline focus");
  [view blur];
  assert(inputBlurs == multilineBlurs + 1 && "multiline blur without typing");
  [view focus];
  assert(inputFocuses == multilineFocuses + 2 && "multiline refocus");
  [view blur];

  // One line is centered in a tall field, and padding and border widths inset it, while drawing and while editing.
  RNSparkTextInput *tall = [RNSparkTextInput new];
  tall->_eventEmitter = std::make_shared<SparkTextInputEventEmitter>();
  NSTextField *tallField = [tall valueForKey:@"field"];
  auto tallProps = std::make_shared<SparkTextInputProps>(); tallProps->defaultText = "Ask anything";
  [tall updateProps:tallProps oldProps:nullptr];
  inputWindow.contentView = tall; tall.frame = NSMakeRect(0, 0, 240, 60); [tall layoutSubviews];
  NSRect text = [tallField.cell drawingRectForBounds:tallField.bounds];
  assert(fabs(NSMidY(text) - 30) <= 1 && NSHeight(text) < 30 && "tall single-line text is centered");
  LayoutMetrics metrics; metrics.contentInsets = { .left = 20, .top = 0, .right = 10, .bottom = 0 };
  [tall updateLayoutMetrics:metrics oldLayoutMetrics:LayoutMetrics{}];
  NSRect padded = [tallField.cell drawingRectForBounds:tallField.bounds];
  assert(NSMinX(padded) >= NSMinX(text) + 20 && NSMaxX(padded) <= NSMaxX(text) - 10 && fabs(NSMidY(padded) - 30) <= 1 && "padding insets the text");
  [tall focus];
  NSText *tallEditor = tallField.currentEditor;
  NSRect editing = [tallField convertRect:tallEditor.frame fromView:tallEditor.superview];
  assert(tallEditor && fabs(NSMidY(editing) - 30) <= 2 && NSMinX(editing) >= NSMinX(text) + 19 && "the field editor uses the centered, padded rect");
  // Borderless drops the bezel and background on both editors; default restores them.
  assert(tallField.bezeled);
  tallProps = std::make_shared<SparkTextInputProps>(*tallProps); tallProps->variant = SparkTextInputVariant::Borderless; Update(tall, tallProps);
  NSScrollView *tallScroll = [tall valueForKey:@"scrollView"];
  assert(!tallField.bezeled && !tallField.drawsBackground && !tallField.bordered && tallScroll.borderType == NSNoBorder && !tallScroll.drawsBackground);
  assert(tallField.focusRingType == NSFocusRingTypeDefault && "borderless keeps the focus ring");
  [tall blur]; [tall focus];
  editing = [tallField convertRect:tallField.currentEditor.frame fromView:tallField.currentEditor.superview];
  assert(fabs(NSMidY(editing) - 30) <= 2 && NSMinX(editing) >= 20 && NSMaxX(editing) <= 230 && "a borderless field edits in the centered, padded rect");
  tallProps = std::make_shared<SparkTextInputProps>(*tallProps); tallProps->variant = SparkTextInputVariant::Default; Update(tall, tallProps);
  assert(tallField.bezeled && tallScroll.borderType == NSBezelBorder && tallScroll.drawsBackground && tallField.bezelStyle == NSTextFieldRoundedBezel);
  // Text color and size come from style.
  tallProps = std::make_shared<SparkTextInputProps>(*tallProps); tallProps->fontSize = 20; tallProps->color = SharedColor{NSColor.systemRedColor}; Update(tall, tallProps);
  NSTextView *tallTextView = [tall valueForKey:@"textView"];
  assert(tallField.font.pointSize == 20 && tallTextView.font.pointSize == 20 && [tallField.textColor isEqual:NSColor.systemRedColor] && [tallTextView.textColor isEqual:NSColor.systemRedColor]);
  [tall blur]; [tall focus];
  assert([((NSTextView *)tallField.currentEditor).textColor isEqual:NSColor.systemRedColor] && ((NSTextView *)tallField.currentEditor).font.pointSize == 20 && "the field editor edits in the style's color and size");
  tallProps = std::make_shared<SparkTextInputProps>(*tallProps); tallProps->fontSize = 0; tallProps->color = SharedColor{}; Update(tall, tallProps);
  assert(tallField.font.pointSize == NSFont.systemFontSize && [tallField.textColor isEqual:NSColor.controlTextColor]);
  tallProps = std::make_shared<SparkTextInputProps>(*tallProps); tallProps->multiline = true; Update(tall, tallProps);
  // Multiline padding moves the text container's origin and narrows it.
  assert(tallTextView.textContainerOrigin.x == 22 && tallTextView.textContainerInset.width == 17);
  [tall blur];
  auto searchInputProps = std::make_shared<SparkTextInputProps>();
  searchInputProps->variant = SparkTextInputVariant::Search;
  searchInputProps->placeholder = "Search";
  Update(tall, searchInputProps);
  NSSearchField *nativeSearch = [tall valueForKey:@"field"];
  assert([nativeSearch isKindOfClass:NSSearchField.class] && [nativeSearch.stringValue isEqual:@"Ask anything"]);
  assert(fabs(NSMidY(nativeSearch.frame) - 30) <= 1 && NSHeight(nativeSearch.frame) == nativeSearch.intrinsicContentSize.height);
  [tall focus];
  NSText *searchEditor = nativeSearch.currentEditor;
  editing = [tall convertRect:searchEditor.frame fromView:searchEditor.superview];
  assert(searchEditor && fabs(NSMidY(editing) - 30) <= 2 && "search editor centered in the row");
  [tall blur];
  Update(tall, std::make_shared<SparkTextInputProps>());
  assert(![[tall valueForKey:@"field"] isKindOfClass:NSSearchField.class]);
  // autoFocus focuses once the view joins a window, and only for its first props.
  RNSparkTextInput *autoInput = [RNSparkTextInput new];
  autoInput->_eventEmitter = std::make_shared<SparkTextInputEventEmitter>();
  auto autoProps = std::make_shared<SparkTextInputProps>(); autoProps->autoFocus = true;
  [autoInput updateProps:autoProps oldProps:nullptr];
  const auto focusesBeforeAuto = inputFocuses;
  inputWindow.contentView = autoInput;
  NSTextField *autoField = [autoInput valueForKey:@"field"];
  assert(autoField.currentEditor && inputWindow.firstResponder == autoField.currentEditor && inputFocuses == focusesBeforeAuto + 1 && "autoFocus");
  [autoInput blur]; Update(autoInput, autoProps);
  assert(!autoField.currentEditor && "autoFocus applies on mount only");
  TestMaxLength(inputWindow);

  RNNativeSelect *select = [RNNativeSelect new];
  auto choices = std::make_shared<NativeSelectProps>();
  choices->itemsJson = R"([{"label":"Same","value":""},{"label":"Same","value":"second"}])";
  choices->value = "second";
  [select updateProps:choices oldProps:nullptr];
  NSPopUpButton *popup = [select valueForKey:@"popUpButton"];
  assert(popup.numberOfItems == 2); assert([popup.selectedItem.representedObject isEqual:@"second"]);
  assert(popup.isBordered);
  select.frame = NSMakeRect(0, 0, 190, 22);
  choices->value = ""; choices->borderless = true; choices->accessibilityHint = "Select an interval";
  [select updateProps:choices oldProps:select->_props];
  assert([popup.selectedItem.representedObject isEqual:@""]);
  assert(!popup.isBordered && NSMaxX(popup.frame) == 190 && NSWidth(popup.frame) < 190);
  assert([popup.accessibilityHelp isEqualToString:@"Select an interval"]);
  [select prepareForRecycle];
  assert(popup.isBordered && popup.accessibilityHelp == nil);
  RNNativeSegmentedControl *segmented = [RNNativeSegmentedControl new];
  auto segments = std::make_shared<NativeSegmentedControlProps>(); segments->segmentsJson = choices->itemsJson; segments->value = "";
  [segmented updateProps:segments oldProps:nullptr];
  NSSegmentedControl *segmentsView = [segmented valueForKey:@"segmentedControl"];
  assert(segmentsView.segmentCount == 2 && segmentsView.selectedSegment == 0);
  [segmented updateEventEmitter:std::make_shared<NativeSegmentedControlEventEmitter>()];
  assert(segmentedSizes.size() == 1);
  segments = std::make_shared<NativeSegmentedControlProps>(*segments);
  segments->segmentsJson = R"([{"label":"Compact","value":""},{"label":"Comfortable","value":"second"},{"label":"Spacious","value":"third"},{"label":"Extra spacious","value":"fourth"}])";
  [segmented updateProps:segments oldProps:segmented->_props];
  assert(segmentedSizes.size() == 2 && segmentedSizes.back().first > 190);
  assert(segmentedSizes.back().first == ceil(segmentsView.intrinsicContentSize.width));
  [segmented updateProps:segments oldProps:segmented->_props];
  assert(segmentedSizes.size() == 2);
  RNTextInputSearch *search = [RNTextInputSearch new];
  search->_eventEmitter = std::make_shared<TextInputSearchEventEmitter>();
  auto searchProps = std::make_shared<TextInputSearchProps>(); searchProps->controlled = true; searchProps->text = "query";
  [search updateProps:searchProps oldProps:nullptr];
  NSSearchField *searchField = [search valueForKey:@"textField"];
  assert([searchField.stringValue isEqual:@"query"]);
  searchField.stringValue = @"new query";
  [search controlTextDidChange:[NSNotification notificationWithName:NSControlTextDidChangeNotification object:searchField]];
  searchProps->text = ""; [search updateProps:searchProps oldProps:search->_props]; assert([searchField.stringValue isEqual:@"new query"]);
  searchProps->eventCount = 1; [search updateProps:searchProps oldProps:search->_props]; assert(searchField.stringValue.length == 0);
  [search prepareForRecycle]; searchProps = std::make_shared<TextInputSearchProps>();
  [search updateProps:searchProps oldProps:nullptr];
  searchField.stringValue = @"typed"; searchProps->defaultText = "later default";
  [search updateProps:searchProps oldProps:search->_props]; assert([searchField.stringValue isEqual:@"typed"]);
  RNSFSymbol *symbol = [RNSFSymbol new]; auto symbolProps = std::make_shared<SFSymbolProps>(); symbolProps->name = "__spark_missing_symbol__";
  [symbol updateProps:symbolProps oldProps:nullptr]; assert(missingSymbols == 0);
  [symbol updateEventEmitter:std::make_shared<SFSymbolEventEmitter>()]; assert(missingSymbols == 1);
  [symbol updateProps:symbolProps oldProps:symbol->_props]; assert(missingSymbols == 1);
  symbolProps->name = "doc"; [symbol updateProps:symbolProps oldProps:symbol->_props];
  symbolProps->name = "__spark_missing_symbol__"; [symbol updateProps:symbolProps oldProps:symbol->_props]; assert(missingSymbols == 2);
  // PlatformColor and asset-catalog colors keep their dynamic NSColor instead of being flattened (or throwing).
  NSImageView *tinted = [symbol valueForKey:@"imageView"]; symbolProps->name = "doc";
  for (NSColor *color in @[NSColor.systemRedColor, NSColor.controlAccentColor, [NSColor colorWithCatalogName:@"System" colorName:@"labelColor"], [NSColor colorWithSRGBRed:0.2 green:0.4 blue:0.6 alpha:1]]) {
    symbolProps->color = SharedColor{color}; [symbol updateProps:symbolProps oldProps:symbol->_props]; assert([tinted.contentTintColor isEqual:color]);
  }
  symbolProps->color = SharedColor{}; [symbol updateProps:symbolProps oldProps:symbol->_props]; assert([tinted.contentTintColor isEqual:NSColor.labelColor]);
  // Buttons report their intrinsic size so JS needs no fixed width; a longer title reports a wider size.
  RNSparkButton *button = [RNSparkButton new]; auto buttonProps = std::make_shared<SparkButtonProps>(); buttonProps->title = "Save";
  [button updateProps:buttonProps oldProps:nullptr]; assert(intrinsicSizes.empty());
  [button updateEventEmitter:std::make_shared<SparkButtonEventEmitter>()];
  assert(intrinsicSizes.size() == 1 && intrinsicSizes[0].first > 20 && intrinsicSizes[0].first < 160 && intrinsicSizes[0].second > 10 && intrinsicSizes[0].second < 36);
  [button updateProps:buttonProps oldProps:button->_props]; assert(intrinsicSizes.size() == 1);
  buttonProps = std::make_shared<SparkButtonProps>(*buttonProps); buttonProps->title = "Save a much longer document title";
  [button updateProps:buttonProps oldProps:button->_props]; assert(intrinsicSizes.size() == 2 && intrinsicSizes[1].first > intrinsicSizes[0].first);
  // Checkbox: a native switch button whose state is controlled by `checked`; a press reports and a rejected change reverts.
  buttonProps = std::make_shared<SparkButtonProps>(*buttonProps); buttonProps->variant = SparkButtonVariant::Checkbox; buttonProps->title = "Amend";
  [button updateProps:buttonProps oldProps:button->_props];
  NSButton *box = [button valueForKey:@"button"];
  assert([box.title isEqual:@"Amend"] && box.state == NSControlStateValueOff && box.allowsMixedState == NO && !box.bordered);
  [box performClick:nil]; assert(buttonPresses == 1 && box.state == NSControlStateValueOn);
  buttonProps = std::make_shared<SparkButtonProps>(*buttonProps); buttonProps->checkedRevision = 1;
  [button updateProps:buttonProps oldProps:button->_props]; assert(box.state == NSControlStateValueOff);
  buttonProps = std::make_shared<SparkButtonProps>(*buttonProps); buttonProps->checked = true; buttonProps->disabled = true;
  [button updateProps:buttonProps oldProps:button->_props]; assert(box.state == NSControlStateValueOn && !box.enabled);
  // Disclosure: the push-disclosure chevron; `checked` is its expanded state and the title is its accessible name.
  buttonProps = std::make_shared<SparkButtonProps>(*buttonProps); buttonProps->variant = SparkButtonVariant::Disclosure; buttonProps->title = "Details"; buttonProps->disabled = false;
  [button updateProps:buttonProps oldProps:button->_props];
  NSButton *disclosure = [button valueForKey:@"button"];
  assert(disclosure != box && disclosure.superview == button && box.superview == nil);
  assert(disclosure.bezelStyle == NSBezelStylePushDisclosure && disclosure.title.length == 0 && [disclosure.accessibilityLabel isEqual:@"Details"] && disclosure.state == NSControlStateValueOn);
  [disclosure performClick:nil]; assert(buttonPresses == 2);
  buttonProps = std::make_shared<SparkButtonProps>(*buttonProps); buttonProps->checked = false; buttonProps->checkedRevision = 2;
  [button updateProps:buttonProps oldProps:button->_props]; assert(disclosure.state == NSControlStateValueOff);
  [button prepareForRecycle]; NSButton *recycled = [button valueForKey:@"button"]; assert(recycled.bezelStyle == NSBezelStyleRounded && recycled.state == NSControlStateValueOff);
  // Progress: a determinate bar holds its value; indeterminate animates; a spinner reports its native size per control size.
  {
    RNSparkProgressIndicator *progress = [RNSparkProgressIndicator new]; auto progressProps = std::make_shared<SparkProgressIndicatorProps>();
    progressProps->indeterminate = false; progressProps->value = 0.4; progressProps->accessibilityLabel = "Fetching";
    [progress updateProps:progressProps oldProps:nullptr];
    NSProgressIndicator *indicator = [progress valueForKey:@"indicator"];
    assert(indicator.style == NSProgressIndicatorStyleBar && !indicator.indeterminate && indicator.doubleValue == 0.4 && [indicator.accessibilityLabel isEqual:@"Fetching"]);
    [progress updateEventEmitter:std::make_shared<SparkProgressIndicatorEventEmitter>()];
    assert(progressSizes.size() == 1 && progressSizes[0].second > 0);
    progressProps = std::make_shared<SparkProgressIndicatorProps>(*progressProps); progressProps->indeterminate = true;
    [progress updateProps:progressProps oldProps:progress->_props]; assert(indicator.indeterminate);
    std::vector<double> spinnerSizes;
    for (auto size : {SparkProgressIndicatorControlSize::Regular, SparkProgressIndicatorControlSize::Small, SparkProgressIndicatorControlSize::Mini}) {
      progressProps = std::make_shared<SparkProgressIndicatorProps>(*progressProps); progressProps->variant = SparkProgressIndicatorVariant::Spinner; progressProps->controlSize = size;
      [progress updateProps:progressProps oldProps:progress->_props];
      assert(indicator.style == NSProgressIndicatorStyleSpinning && progressSizes.back().first == progressSizes.back().second);
      spinnerSizes.push_back(progressSizes.back().first);
    }
    assert(spinnerSizes[0] > spinnerSizes[1] && spinnerSizes[1] > spinnerSizes[2]);
    // AppKit draws bars in two sizes only; React rejects `mini` for bars.
    std::vector<double> barHeights;
    for (auto size : {SparkProgressIndicatorControlSize::Regular, SparkProgressIndicatorControlSize::Small}) {
      progressProps = std::make_shared<SparkProgressIndicatorProps>(*progressProps); progressProps->variant = SparkProgressIndicatorVariant::Bar; progressProps->controlSize = size;
      [progress updateProps:progressProps oldProps:progress->_props];
      barHeights.push_back(progressSizes.back().second);
    }
    assert(barHeights[0] > barHeights[1]);
  }
  // Symbol and control size: the image leads the title, smaller sizes shrink the control and its font, and a missing
  // symbol is reported once (also when the emitter arrives after the props) while the title stays.
  {
    RNSparkButton *iconButton = [RNSparkButton new]; auto iconProps = std::make_shared<SparkButtonProps>(); iconProps->title = "Generate"; iconProps->symbol = "sparkles";
    [iconButton updateProps:iconProps oldProps:nullptr];
    NSButton *control = [iconButton valueForKey:@"button"];
    assert(control.image && control.imagePosition == NSImageLeading && [control.title isEqual:@"Generate"] && control.controlSize == NSControlSizeRegular);
    [iconButton updateEventEmitter:std::make_shared<SparkButtonEventEmitter>()];
    NSSize regular = control.intrinsicContentSize;
    for (auto size : {SparkButtonControlSize::Small, SparkButtonControlSize::Mini}) {
      iconProps = std::make_shared<SparkButtonProps>(*iconProps); iconProps->controlSize = size;
      [iconButton updateProps:iconProps oldProps:iconButton->_props];
      assert(control.controlSize == (size == SparkButtonControlSize::Small ? NSControlSizeSmall : NSControlSizeMini));
      assert(control.font.pointSize == [NSFont systemFontSizeForControlSize:control.controlSize] && control.intrinsicContentSize.height < regular.height);
    }
    iconProps = std::make_shared<SparkButtonProps>(*iconProps); iconProps->symbol = "";
    [iconButton updateProps:iconProps oldProps:iconButton->_props]; assert(!control.image && control.imagePosition == NSNoImage);
    RNSparkButton *missing = [RNSparkButton new]; auto missingProps = std::make_shared<SparkButtonProps>(); missingProps->title = "Go"; missingProps->symbol = "__spark_missing_symbol__";
    [missing updateProps:missingProps oldProps:nullptr]; assert(missingButtonSymbols.empty());
    [missing updateEventEmitter:std::make_shared<SparkButtonEventEmitter>()];
    [missing updateProps:missingProps oldProps:missing->_props];
    assert(missingButtonSymbols.size() == 1 && missingButtonSymbols[0] == "__spark_missing_symbol__");
    // Coming back to a missing symbol after another one reports it again.
    for (const char *name : {"plus", "__spark_missing_symbol__"}) {
      missingProps = std::make_shared<SparkButtonProps>(*missingProps); missingProps->symbol = name;
      [missing updateProps:missingProps oldProps:missing->_props];
    }
    assert(missingButtonSymbols.size() == 2);
    assert([((NSButton *)[missing valueForKey:@"button"]).title isEqual:@"Go"]);
  }
  // Segmented control size and distribution.
  RNNativeSegmentedControl *sized = [RNNativeSegmentedControl new];
  auto sizedProps = std::make_shared<NativeSegmentedControlProps>(); sizedProps->segmentsJson = R"([{"label":"A","value":"a"},{"label":"Longer","value":"b"}])"; sizedProps->value = "a";
  [sized updateProps:sizedProps oldProps:nullptr];
  NSSegmentedControl *sizedView = [sized valueForKey:@"segmentedControl"];
  assert(sizedView.controlSize == NSControlSizeRegular && sizedView.segmentDistribution == NSSegmentDistributionFit && [sizedView widthForSegment:0] >= 64);
  sizedProps = std::make_shared<NativeSegmentedControlProps>(*sizedProps); sizedProps->controlSize = NativeSegmentedControlControlSize::Small;
  [sized updateProps:sizedProps oldProps:sized->_props];
  assert(sizedView.controlSize == NSControlSizeSmall && sizedView.font.pointSize == [NSFont systemFontSizeForControlSize:NSControlSizeSmall] && [sizedView widthForSegment:0] < 64);
  sizedProps = std::make_shared<NativeSegmentedControlProps>(*sizedProps); sizedProps->distribution = NativeSegmentedControlDistribution::Fill;
  [sized updateProps:sizedProps oldProps:sized->_props];
  assert(sizedView.segmentDistribution == NSSegmentDistributionFillEqually && [sizedView widthForSegment:0] == 0 && [sizedView widthForSegment:1] == 0);
  // Layout direction: Fabric's resolved direction reaches each AppKit control and follows later updates.
  LayoutMetrics ltr{LayoutDirection::LeftToRight}, rtl{LayoutDirection::RightToLeft};
  const auto R = NSUserInterfaceLayoutDirectionRightToLeft, L = NSUserInterfaceLayoutDirectionLeftToRight;
  NSWindow *window = [[NSWindow alloc] initWithContentRect:NSMakeRect(0, 0, 400, 200) styleMask:NSWindowStyleMaskBorderless backing:NSBackingStoreBuffered defer:NO];
  // Search: the magnifier and cancel button live in subviews NSSearchField creates lazily; they mirror too.
  RNTextInputSearch *rtlSearch = [RNTextInputSearch new]; rtlSearch.frame = NSMakeRect(0, 0, 300, 24);
  [window.contentView addSubview:rtlSearch];
  [rtlSearch updateLayoutMetrics:rtl oldLayoutMetrics:LayoutMetrics{}];
  NSSearchField *rtlField = [rtlSearch valueForKey:@"textField"]; [rtlField layoutSubtreeIfNeeded];
  auto magnifierX = [](NSSearchField *field) { return NSMidX([(NSSearchFieldCell *)field.cell searchButtonRectForBounds:field.bounds]); };
  assert(rtlField.subviews.count > 0);
  for (NSView *subview in rtlField.subviews) assert(subview.userInterfaceLayoutDirection == R);
  assert(rtlField.userInterfaceLayoutDirection == R && rtlField.alignment == NSTextAlignmentRight && magnifierX(rtlField) > 150);
  [rtlSearch updateLayoutMetrics:ltr oldLayoutMetrics:rtl];
  for (NSView *subview in rtlField.subviews) assert(subview.userInterfaceLayoutDirection == L);
  assert(rtlField.alignment == NSTextAlignmentLeft && magnifierX(rtlField) < 150);
  [rtlSearch updateLayoutMetrics:rtl oldLayoutMetrics:ltr]; assert(magnifierX(rtlField) > 150 && rtlField.alignment == NSTextAlignmentRight);
  // Segmented control: segments run from the right in RTL; indices and values keep their JS order.
  segments->segmentsJson = R"([{"label":"One","value":"one"},{"label":"Two","value":"two"},{"label":"Three","value":"three"}])"; segments->value = "one";
  [segmented updateProps:segments oldProps:segmented->_props]; segmented.frame = NSMakeRect(0, 40, 300, 28); [window.contentView addSubview:segmented];
  auto leftmostSegment = [&] {
    NSString *label; CGFloat minX = INFINITY;
    for (id segment in [segmentsView.cell accessibilityChildren]) if (NSMinX([segment accessibilityFrame]) < minX) { minX = NSMinX([segment accessibilityFrame]); label = [segment accessibilityLabel]; }
    return label;
  };
  [segmented updateLayoutMetrics:ltr oldLayoutMetrics:LayoutMetrics{}]; assert([leftmostSegment() isEqual:@"One"] && segmentsView.selectedSegment == 0);
  [segmented updateLayoutMetrics:rtl oldLayoutMetrics:ltr];
  assert(segmentsView.userInterfaceLayoutDirection == R && [leftmostSegment() isEqual:@"Three"] && segmentsView.selectedSegment == 0);
  [segmented updateLayoutMetrics:ltr oldLayoutMetrics:rtl]; assert(segmentsView.userInterfaceLayoutDirection == L && [leftmostSegment() isEqual:@"One"]);
  // Pop-up button, symbol image and text field.
  NSImageView *symbolView = [symbol valueForKey:@"imageView"];
  for (auto metrics : {rtl, ltr, rtl}) {
    auto direction = metrics.layoutDirection == LayoutDirection::RightToLeft ? R : L;
    [select updateLayoutMetrics:metrics oldLayoutMetrics:LayoutMetrics{}]; assert(popup.userInterfaceLayoutDirection == direction);
    [symbol updateLayoutMetrics:metrics oldLayoutMetrics:LayoutMetrics{}]; assert(symbolView.userInterfaceLayoutDirection == direction);
    [view updateLayoutMetrics:metrics oldLayoutMetrics:LayoutMetrics{}];
    assert(field.userInterfaceLayoutDirection == direction && field.alignment == (direction == R ? NSTextAlignmentRight : NSTextAlignmentLeft));
  }
  // Radio group: one NSButton radio per option; a click reports the choice and snaps back until the app accepts it.
  {
    RNSparkRadioGroup *group = [RNSparkRadioGroup new]; group->_eventEmitter = std::make_shared<SparkRadioGroupEventEmitter>();
    auto radioProps = std::make_shared<SparkRadioGroupProps>();
    radioProps->itemsJson = "[{\"label\":\"Comment\",\"value\":\"comment\"},{\"label\":\"Approve\",\"value\":\"approve\"},{\"label\":\"Request changes\",\"value\":\"request\"}]";
    radioProps->value = "comment"; radioProps->accessibilityLabel = "Review"; radioProps->testId = "review-kind";
    [group updateProps:radioProps oldProps:nullptr];
    NSStackView *stack = [group valueForKey:@"stack"];
    NSArray<NSButton *> *radios = (NSArray<NSButton *> *)stack.arrangedSubviews;
    assert(radios.count == 3 && [radios[2].title isEqual:@"Request changes"] && stack.orientation == NSUserInterfaceLayoutOrientationVertical);
    for (NSButton *radio in radios) assert(radio.enabled && radio.controlSize == NSControlSizeRegular);
    assert(radios[0].state == NSControlStateValueOn && radios[1].state == NSControlStateValueOff && radios[2].state == NSControlStateValueOff);
    assert([stack.accessibilityRole isEqual:NSAccessibilityRadioGroupRole] && [stack.accessibilityLabel isEqual:@"Review"]);
    assert(radioSizes.size() == 1 && radioSizes[0].first > 0 && radioSizes[0].second > 0);
    double verticalHeight = radioSizes[0].second;
    [radios[1] performClick:nil];
    assert(radioChanges.size() == 1 && radioChanges[0] == "approve" && radios[1].state == NSControlStateValueOn && radios[0].state == NSControlStateValueOff);
    radioProps = std::make_shared<SparkRadioGroupProps>(*radioProps); radioProps->selectionRevision = 1;
    [group updateProps:radioProps oldProps:group->_props];
    assert(radios[0].state == NSControlStateValueOn && radios[1].state == NSControlStateValueOff);
    [radios[0] performClick:nil]; assert(radioChanges.size() == 1 && radios[0].state == NSControlStateValueOn);
    radioProps = std::make_shared<SparkRadioGroupProps>(*radioProps); radioProps->value = "request"; radioProps->orientation = SparkRadioGroupOrientation::Horizontal; radioProps->controlSize = SparkRadioGroupControlSize::Small; radioProps->enabled = false;
    [group updateProps:radioProps oldProps:group->_props];
    assert(radios[2].state == NSControlStateValueOn && radios[0].state == NSControlStateValueOff && stack.orientation == NSUserInterfaceLayoutOrientationHorizontal);
    for (NSButton *radio in radios) assert(!radio.enabled && radio.controlSize == NSControlSizeSmall);
    assert(radioSizes.back().second < verticalHeight && radioSizes.back().first > radioSizes[0].first);
    [group prepareForRecycle]; assert(stack.arrangedSubviews.count == 0);
  }
  puts("Native text control tests passed");
} }
