#import <RCTUIKit/RCTUIView.h>
#include <cstdio>

@interface ClippedView : RCTUIView
@end
@implementation ClippedView {
  @public
  RCTPlatformView *_containerView;
  BOOL _useCustomContainerView;
}
- (RCTPlatformView *)effectiveContentView { return self; }
#include "CurrentContainerView.inc"
@end

int main()
{
  @autoreleasepool {
    // A recycled view still uses its old container when React mounts the first new child.
    ClippedView *view = [[ClippedView alloc] initWithFrame:NSMakeRect(0, 0, 100, 100)];
    view->_useCustomContainerView = YES;
    RCTUIView *first = [RCTUIView new], *second = [RCTUIView new];
    @try {
      [view.currentContainerView insertSubview:second atIndex:0];
      [view.currentContainerView insertSubview:first atIndex:0];
    } @catch (NSException *exception) {
      printf("FAIL mounting a child: %s\n", exception.reason.UTF8String);
      return 1;
    }
    if (![view->_containerView.subviews isEqual:(@[ first, second ])]) { puts("FAIL children are out of order"); return 1; }
    if (!view->_containerView.flipped) { puts("FAIL children are placed from the bottom"); return 1; }
    puts("Clipped container passed");
    return 0;
  }
}
