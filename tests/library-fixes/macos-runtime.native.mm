#import <AppKit/AppKit.h>
#import "RCTUIView.h"
#include <cassert>
#include <initializer_list>

static BOOL hidden;
@interface TimingProbe : NSObject
- (void)setup;
@end
static TimingProbe *application;
#define RCTSharedApplication() application
#define RCTExecuteOnMainQueue(block) block()
@implementation TimingProbe {
  BOOL _paused, _inBackground;
  NSMutableDictionary *_timers;
  id _bridge, _timingDelegate;
}
- (BOOL)isHidden { return hidden; }
- (BOOL)background { return _inBackground; }
- (void)stopTimers { _paused = YES; }
- (void)startTimers { _paused = NO; }
- (void)didUpdateFrame:(id)frame {}
#include "Timing.inc"
@end

int main() {
  @autoreleasepool {
    RCTUIView *view = [[RCTUIView alloc] initWithFrame:NSMakeRect(0, 0, 40, 40)];
    auto appKitClips = (BOOL (*)(id, SEL))[NSView instanceMethodForSelector:@selector(clipsToBounds)];
    for (BOOL clip : {YES, NO, YES}) {
      view.clipsToBounds = clip;
      assert(appKitClips(view, @selector(clipsToBounds)) == clip);
    }
    NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
    for (BOOL initial : {NO, YES}) {
      hidden = initial;
      application = [TimingProbe new];
      [application setup];
      assert(application.background == initial);
      for (BOOL state : {YES, NO, YES, NO}) {
        hidden = state;
        [center postNotificationName:state ? NSApplicationDidHideNotification : NSApplicationDidUnhideNotification object:nil];
        assert(application.background == state);
      }
      [application invalidate];
      [center postNotificationName:NSApplicationDidHideNotification object:nil];
      assert(!application.background);
    }
    puts("Clipping and timing passed");
  }
}
