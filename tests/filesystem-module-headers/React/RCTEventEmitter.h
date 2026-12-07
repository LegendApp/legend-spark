#pragma once
#import <React/RCTBridgeModule.h>
// The test driver implements this emitter and records the events it is sent.
@interface RCTEventEmitter : NSObject
- (void)sendEventWithName:(NSString *)name body:(id)body;
- (void)invalidate;
@end
