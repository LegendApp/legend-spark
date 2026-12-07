#import "SparkFileWatch.h"
#include <cassert>

static dispatch_semaphore_t changes;
static dispatch_queue_t queue;
static void drain(SparkRecursiveWatch *watch) {
  FSEventStreamFlushSync(watch.stream);
  dispatch_sync(queue, ^{});
  while (dispatch_semaphore_wait(changes, DISPATCH_TIME_NOW) == 0) {}
}
static void changed(SparkRecursiveWatch *watch, const char *step) {
  FSEventStreamFlushSync(watch.stream);
  if (dispatch_semaphore_wait(changes, dispatch_time(DISPATCH_TIME_NOW, 10 * NSEC_PER_SEC)) != 0) {
    fprintf(stderr, "No invalidation after %s\n", step); exit(1);
  }
  drain(watch);
}
static SparkRecursiveWatch *start(NSString *path, NSError **error) {
  return SparkStartRecursiveWatch(path, queue, ^{ dispatch_semaphore_signal(changes); }, error);
}
int main(int argc, const char **argv) { @autoreleasepool {
  changes = dispatch_semaphore_create(0);
  queue = dispatch_queue_create("watch-test", DISPATCH_QUEUE_SERIAL);
  NSFileManager *fm = NSFileManager.defaultManager;
  NSString *root = [@(argv[1]) stringByAppendingPathComponent:@"missing/nested/library"];
  NSError *error = nil;
  SparkRecursiveWatch *watch = start(root, &error);
  assert(watch && !error);
  drain(watch);
  assert([fm createDirectoryAtPath:root withIntermediateDirectories:YES attributes:nil error:nil]);
  changed(watch, "creating missing root");
  NSString *child = [root stringByAppendingPathComponent:@"child"];
  assert([fm createDirectoryAtPath:child withIntermediateDirectories:NO attributes:nil error:nil]);
  changed(watch, "creating child directory");
  assert([@"hello" writeToFile:[child stringByAppendingPathComponent:@"song.txt"] atomically:YES encoding:NSUTF8StringEncoding error:nil]);
  changed(watch, "writing nested file");
  assert([fm removeItemAtPath:root error:nil]);
  changed(watch, "deleting root");
  assert([fm createDirectoryAtPath:root withIntermediateDirectories:YES attributes:nil error:nil]);
  changed(watch, "recreating root");
  [watch stop];
  assert(!watch.stream);
  NSString *regularFile = [root stringByAppendingPathComponent:@"after.txt"];
  assert([@"bye" writeToFile:regularFile atomically:YES encoding:NSUTF8StringEncoding error:nil]);
  assert(dispatch_semaphore_wait(changes, dispatch_time(DISPATCH_TIME_NOW, 200 * NSEC_PER_MSEC)) != 0);
  for (NSString *path in @[regularFile, [regularFile stringByAppendingPathComponent:@"child"], [regularFile stringByAppendingPathComponent:@"missing/nested"]]) {
    assert(!start(path, &error));
    assert([error.domain isEqual:NSPOSIXErrorDomain] && error.code == ENOTDIR);
  }
  watch = start(root, &error);
  assert(watch && !error);
  drain(watch);
  assert([fm removeItemAtPath:root error:nil]);
  changed(watch, "deleting existing watched root");
  puts("Recursive watches passed");
} }
