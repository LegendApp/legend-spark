#import <CoreVideo/CoreVideo.h>
#import <Foundation/Foundation.h>
#include <atomic>
#include <cstdio>
#include <mutex>
#include <unistd.h>
#include <vector>

#define RCTAssert(condition, ...) assert(condition)
@interface RCTPlatformDisplayLink : NSObject
@property (nonatomic, readonly) NSTimeInterval timestamp;
@end
@implementation RCTPlatformDisplayLink
@end
#include "FrameLink.inc"

@interface Target : NSObject {
  @public
  std::vector<double> calls, timestamps;
}
@end
@implementation Target
- (void)tick:(RCTPlatformDisplayLink *)link { calls.push_back(CFAbsoluteTimeGetCurrent()); timestamps.push_back(link.timestamp); }
@end

static void runFor(double seconds) { [NSRunLoop.mainRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:seconds]]; }
static int failed = 0;
static void expect(bool passed, const char *what) { if (!passed) { printf("FAIL %s\n", what); failed = 1; } }

int main()
{
  @autoreleasepool {
    CVDisplayLinkRef probe = NULL;
    if (CVDisplayLinkCreateWithActiveCGDisplays(&probe) != kCVReturnSuccess) { puts("Frame link skipped: no display"); return 0; }
    CVDisplayLinkRelease(probe);
    Target *target = [Target new];
    WorkletsFrameLink *link = [WorkletsFrameLink displayLinkWithTarget:target selector:@selector(tick:)];
    [link addToRunLoop:NSRunLoop.mainRunLoop forMode:NSRunLoopCommonModes];
    double period = [link duration];
    [link setPaused:NO];
    runFor(0.3);
    expect(target->calls.size() > 3, "the display delivers frames");

    // Many pulses pass while the main thread is busy.
    usleep(200000);
    double end = CFAbsoluteTimeGetCurrent();
    runFor(0.3);
    int burst = 0;
    for (double call : target->calls) burst += call >= end && call < end + period / 2;
    // One that was waiting, and perhaps the next pulse. A replay would be twelve.
    expect(burst <= 2, "frames missed while the main thread was busy are not replayed");
    for (size_t i = 1; i < target->timestamps.size(); i++) expect(target->timestamps[i] > target->timestamps[i - 1], "timestamps increase");

    // A pulse queues a frame that the main thread hasn't run yet.
    usleep(100000);
    [link invalidate];
    size_t delivered = target->calls.size();
    runFor(0.1);
    [link setPaused:NO];
    runFor(0.1);
    expect(target->calls.size() == delivered && [link isPaused], "an invalidated link delivers nothing and stays stopped");
    if (!failed) puts("Frame link passed");
    return failed;
  }
}
