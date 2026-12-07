#import "SparkFileWatch.h"
#import <sys/stat.h>
#import <errno.h>
#import <stdlib.h>

@interface SparkRecursiveWatch ()
@property (readwrite) FSEventStreamRef stream;
@property NSString *path;
@property (copy) void (^changed)(void);
@end
@implementation SparkRecursiveWatch
- (void)stop { if (_stream) { FSEventStreamStop(_stream); FSEventStreamInvalidate(_stream); FSEventStreamRelease(_stream); _stream = NULL; } }
- (void)dealloc { [self stop]; }
@end
static void RecursiveChanges(ConstFSEventStreamRef stream, void *info, size_t count, void *paths, const FSEventStreamEventFlags flags[], const FSEventStreamEventId ids[]) {
  SparkRecursiveWatch *watch = (__bridge SparkRecursiveWatch *)info;
  NSArray *changed = (__bridge NSArray *)paths;
  for (NSUInteger i = 0; i < count; i++) {
    NSString *path = changed[i];
    if ([watch.path isEqual:@"/"] || (flags[i] & (kFSEventStreamEventFlagMustScanSubDirs | kFSEventStreamEventFlagRootChanged)) || [path isEqual:watch.path] || [path hasPrefix:[watch.path stringByAppendingString:@"/"]] || [watch.path hasPrefix:[path stringByAppendingString:@"/"]]) { watch.changed(); break; }
  }
}
static id PosixFailure(NSError **error, int code) {
  if (error) *error = [NSError errorWithDomain:NSPOSIXErrorDomain code:code userInfo:nil];
  return nil;
}

SparkRecursiveWatch *SparkStartRecursiveWatch(NSString *path, dispatch_queue_t queue, void (^changed)(void), NSError **error) {
  if (error) *error = nil;
  NSString *existing = path;
  NSMutableArray<NSString *> *missing = [NSMutableArray new];
  struct stat info;
  while (stat(existing.fileSystemRepresentation, &info) != 0) {
    if (errno != ENOENT) return PosixFailure(error, errno);
    [missing insertObject:existing.lastPathComponent atIndex:0];
    existing = existing.stringByDeletingLastPathComponent;
  }
  if (!S_ISDIR(info.st_mode)) return PosixFailure(error, ENOTDIR);
  // Keep real filesystem paths: Foundation can strip /private while a path
  // exists, then preserve it after deletion, breaking event comparisons.
  char *resolved = realpath(existing.fileSystemRepresentation, NULL);
  if (!resolved) return PosixFailure(error, errno);
  NSString *ancestor = [NSString stringWithUTF8String:resolved]; free(resolved);
  SparkRecursiveWatch *watch = [SparkRecursiveWatch new];
  watch.path = ancestor;
  for (NSString *component in missing) watch.path = [watch.path stringByAppendingPathComponent:component];
  watch.changed = changed;
  FSEventStreamContext context = {0, (__bridge void *)watch, NULL, NULL, NULL};
  // Observe the parent too, keeping deletion/replacement of the root visible.
  NSArray *roots = @[[ancestor stringByDeletingLastPathComponent]];
  watch.stream = FSEventStreamCreate(NULL, RecursiveChanges, &context, (__bridge CFArrayRef)roots, kFSEventStreamEventIdSinceNow, 0.05,
    kFSEventStreamCreateFlagUseCFTypes | kFSEventStreamCreateFlagFileEvents | kFSEventStreamCreateFlagWatchRoot | kFSEventStreamCreateFlagNoDefer);
  if (!watch.stream) return nil;
  FSEventStreamSetDispatchQueue(watch.stream, queue);
  if (!FSEventStreamStart(watch.stream)) { [watch stop]; return nil; }
  return watch;
}
