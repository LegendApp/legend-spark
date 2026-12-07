#import <Foundation/Foundation.h>
#import <CoreServices/CoreServices.h>

NS_ASSUME_NONNULL_BEGIN

@interface SparkRecursiveWatch : NSObject
@property (readonly) FSEventStreamRef stream;
- (void)stop;
@end

/** Calls `changed` on `queue` when `path` or anything below it changes, including a path that does not exist yet
    and the path's own deletion or replacement. Returns nil with a POSIX error for an unusable path, or with a nil
    error when FSEvents cannot create or start the stream. */
FOUNDATION_EXPORT SparkRecursiveWatch *_Nullable SparkStartRecursiveWatch(NSString *path, dispatch_queue_t queue, void (^changed)(void), NSError **error);

NS_ASSUME_NONNULL_END
