#import <React/RCTViewComponentView.h>
#import <TargetConditionals.h>

#if TARGET_OS_OSX
#import <AppKit/AppKit.h>
@interface RNTextInputSearchField : NSSearchField
@end

static inline NSRect RNSparkSearchFrame(NSRect bounds, CGFloat height) {
  if (height > 0 && height < NSHeight(bounds)) {
    bounds.origin.y += floor((NSHeight(bounds) - height) / 2);
    bounds.size.height = height;
  }
  return bounds;
}
#else
#import <UIKit/UIKit.h>
#endif

NS_ASSUME_NONNULL_BEGIN

@interface RNTextInputSearch : RCTViewComponentView
@end

NS_ASSUME_NONNULL_END
