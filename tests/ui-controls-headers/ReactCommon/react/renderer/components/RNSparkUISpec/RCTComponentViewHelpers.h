#pragma once
#import <Foundation/Foundation.h>
@protocol RCTNativeSelectViewProtocol @end
@protocol RCTNativeSegmentedControlViewProtocol @end
@protocol RCTTextInputSearchViewProtocol @end
@protocol RCTSFSymbolViewProtocol @end
inline void RCTTextInputSearchHandleCommand(id view, const NSString *name, const NSArray *args) {}
@protocol RCTSparkTextInputViewProtocol
- (void)focus;
- (void)blur;
@end
inline void RCTSparkTextInputHandleCommand(id<RCTSparkTextInputViewProtocol> view, const NSString *name, const NSArray *args) {
  if ([name isEqual:@"focus"]) [view focus];
  if ([name isEqual:@"blur"]) [view blur];
}
