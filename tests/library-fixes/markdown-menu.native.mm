#import "ENRMContextMenuTextView+macOS.h"
#include <cstdio>

int main()
{
  @autoreleasepool {
    [NSApplication sharedApplication];
    ENRMContextMenuTextView *text = [[ENRMContextMenuTextView alloc] initWithFrame:NSMakeRect(0, 0, 200, 100)];
    text.string = @"Look here";
    text.editable = NO;
    text.contextMenuProvider = ^NSMenu *(NSMenu *base, NSTextView *view) { return base; };
    text.selectedRange = NSMakeRange(0, 4);
    NSEvent *click = [NSEvent mouseEventWithType:NSEventTypeRightMouseDown location:NSMakePoint(10, 90) modifierFlags:0
      timestamp:0 windowNumber:0 context:nil eventNumber:0 clickCount:1 pressure:1];
    NSMenu *menu = [text menuForEvent:click];
    if (!menu) { puts("No menu"); return 1; }
    // Command-C closes the menu before it copies.
    if ([menu.delegate respondsToSelector:@selector(menuDidClose:)]) [menu.delegate menuDidClose:menu];
    if (!NSEqualRanges(text.selectedRange, NSMakeRange(0, 4))) { puts("Closing the menu dropped the selection"); return 1; }
    puts("Markdown menu passed");
  }
}
