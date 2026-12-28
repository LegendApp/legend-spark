#import "RNDesktopFileSystem.h"
#import <RNDesktopApp/SparkDesktop.h>
#import "../packages/desktop-app/macos/SparkDesktopError.h"
#include <cassert>

// Desktop-app helpers the module links against.
NSString *SparkJSON(id value) { return [[NSString alloc] initWithData:[NSJSONSerialization dataWithJSONObject:value options:NSJSONWritingFragmentsAllowed error:nil] encoding:NSUTF8StringEncoding]; }
NSDictionary *SparkArgs(NSString *json) { return [NSJSONSerialization JSONObjectWithData:[json dataUsingEncoding:NSUTF8StringEncoding] options:0 error:nil]; }
void SparkReject(RCTPromiseRejectBlock reject, NSError *error) { reject(SparkDesktopErrorCode(error), error.localizedDescription, error); }
void SparkInvalid(RCTPromiseRejectBlock reject, NSString *message) { reject(@"E_INVALID_ARGUMENT", message, nil); }
NSString *SparkStorageNamespace(void) { return @"spark.filesystem.test"; }

static dispatch_semaphore_t events;
static NSMutableArray<NSString *> *eventIDs;
static NSMutableDictionary<NSString *, NSString *> *eventPaths;
@implementation RCTEventEmitter
- (void)sendEventWithName:(NSString *)name body:(id)body {
  @synchronized (eventIDs) { [eventIDs addObject:body[@"id"]]; if ([body[@"path"] isKindOfClass:NSString.class]) eventPaths[body[@"id"]] = body[@"path"]; }
  dispatch_semaphore_signal(events);
}
- (void)invalidate {}
@end
@interface RNDesktopFileSystem (Test)
- (void)call:(NSString *)method args:(NSString *)json resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject;
@end

static NSString *call(RNDesktopFileSystem *module, NSString *method, NSDictionary *args) {
  dispatch_semaphore_t done = dispatch_semaphore_create(0);
  __block NSString *code;
  [module call:method args:SparkJSON(args) resolve:^(id) { dispatch_semaphore_signal(done); }
    reject:^(NSString *value, NSString *, NSError *) { code = value; dispatch_semaphore_signal(done); }];
  assert(dispatch_semaphore_wait(done, dispatch_time(DISPATCH_TIME_NOW, 5 * NSEC_PER_SEC)) == 0);
  return code;
}
static void clearEvents(void) {
  while (dispatch_semaphore_wait(events, DISPATCH_TIME_NOW) == 0) {}
  @synchronized (eventIDs) { [eventIDs removeAllObjects]; }
}
static void expectEvent(NSString *watchID, const char *step) {
  NSDate *deadline = [NSDate dateWithTimeIntervalSinceNow:10];
  while (deadline.timeIntervalSinceNow > 0) {
    @synchronized (eventIDs) { if ([eventIDs containsObject:watchID]) return; }
    dispatch_semaphore_wait(events, dispatch_time(DISPATCH_TIME_NOW, 100 * NSEC_PER_MSEC));
  }
  fprintf(stderr, "No %s event after %s\n", watchID.UTF8String, step); exit(1);
}

int main(int argc, const char **argv) { @autoreleasepool {
  events = dispatch_semaphore_create(0);
  eventIDs = [NSMutableArray new];
  eventPaths = [NSMutableDictionary new];
  NSFileManager *fm = NSFileManager.defaultManager;
  NSString *directory = @(argv[1]);
  NSString *root = [directory stringByAppendingPathComponent:@"library"];
  NSString *file = [directory stringByAppendingPathComponent:@"note.txt"];
  assert([@"hello" writeToFile:file atomically:YES encoding:NSUTF8StringEncoding error:nil]);
  RNDesktopFileSystem *module = [RNDesktopFileSystem new];

  // One id space covers recursive and single-path watches.
  NSDictionary *tree = @{ @"path": root, @"id": @"tree", @"recursive": @YES };
  NSDictionary *note = @{ @"path": file, @"id": @"note" };
  assert(!call(module, @"watch", tree));
  assert([call(module, @"watch", tree) isEqual:@"E_INVALID_ARGUMENT"]);
  assert([call(module, @"watch", @{ @"path": file, @"id": @"tree" }) isEqual:@"E_INVALID_ARGUMENT"]);
  assert(!call(module, @"watch", note));
  assert([call(module, @"watch", note) isEqual:@"E_INVALID_ARGUMENT"]);
  assert([call(module, @"watch", @{ @"path": root, @"id": @"note", @"recursive": @YES }) isEqual:@"E_INVALID_ARGUMENT"]);

  // The rejected duplicates left the original watches running.
  assert([fm createDirectoryAtPath:root withIntermediateDirectories:NO attributes:nil error:nil]);
  expectEvent(@"tree", "creating the recursive root");
  assert([@"changed" writeToFile:file atomically:YES encoding:NSUTF8StringEncoding error:nil]);
  expectEvent(@"note", "replacing the watched file");
  @synchronized (eventIDs) { assert([eventPaths[@"note"].stringByResolvingSymlinksInPath isEqual:file.stringByResolvingSymlinksInPath]); }

  // A recursive watch below a regular file has no directory to watch.
  for (NSString *path in @[ file, [file stringByAppendingPathComponent:@"child"], [file stringByAppendingPathComponent:@"missing/nested"] ])
    assert([call(module, @"watch", @{ @"path": path, @"id": @"under-file", @"recursive": @YES }) isEqual:@"E_NOT_FOUND"]);

  // Unwatching frees the id.
  assert(!call(module, @"unwatch", @{ @"id": @"tree" }));
  assert(!call(module, @"watch", tree));
  assert(!call(module, @"unwatch", @{ @"id": @"note" }));
  assert(!call(module, @"watch", note));

  // A reload invalidates the module: no watch reports again and every id is free.
  [module invalidate];
  assert(!call(module, @"list", @{ @"path": directory }));
  clearEvents();
  assert([@"after" writeToFile:[root stringByAppendingPathComponent:@"after.txt"] atomically:YES encoding:NSUTF8StringEncoding error:nil]);
  assert([@"after" writeToFile:file atomically:YES encoding:NSUTF8StringEncoding error:nil]);
  assert(dispatch_semaphore_wait(events, dispatch_time(DISPATCH_TIME_NOW, 500 * NSEC_PER_MSEC)) != 0);
  assert(!call(module, @"watch", tree));
  assert(!call(module, @"watch", note));
  [module invalidate];
  assert(!call(module, @"list", @{ @"path": directory }));

  // Typed listing names what each entry is without following links.
  assert([fm createSymbolicLinkAtPath:[directory stringByAppendingPathComponent:@"link"] withDestinationPath:root error:nil]);
  __block NSArray *entries; __block NSDictionary *fileInfo, *linkInfo;
  dispatch_group_t reads = dispatch_group_create();
  void (^read)(NSString *, NSString *, void (^)(id)) = ^(NSString *method, NSString *path, void (^take)(id)) {
    dispatch_group_enter(reads);
    [module call:method args:SparkJSON(@{ @"path": path }) resolve:^(NSString *json) {
      take([NSJSONSerialization JSONObjectWithData:[json dataUsingEncoding:NSUTF8StringEncoding] options:0 error:nil]); dispatch_group_leave(reads);
    } reject:^(NSString *, NSString *, NSError *) { assert(false); }];
  };
  read(@"listEntries", directory, ^(id value) { entries = value; });
  read(@"stat", file, ^(id value) { fileInfo = value; });
  read(@"stat", [directory stringByAppendingPathComponent:@"link"], ^(id value) { linkInfo = value; });
  assert(dispatch_group_wait(reads, dispatch_time(DISPATCH_TIME_NOW, 5 * NSEC_PER_SEC)) == 0);
  NSMutableDictionary *types = [NSMutableDictionary new];
  for (NSDictionary *entry in entries) types[entry[@"name"]] = entry[@"type"];
  assert([types[@"library"] isEqual:@"directory"] && [types[@"note.txt"] isEqual:@"file"] && [types[@"link"] isEqual:@"symlink"]);
  assert([fileInfo[@"type"] isEqual:@"file"] && [fileInfo[@"size"] isEqual:@5] && [fileInfo[@"identity"] length]);
  assert([linkInfo[@"type"] isEqual:@"symlink"] && !linkInfo[@"identity"]);
  assert(call(module, @"listEntries", @{ @"path": file }));
  assert([call(module, @"listEntries", @{ @"path": [directory stringByAppendingPathComponent:@"absent"] }) isEqual:@"E_NOT_FOUND"]);
  assert([call(module, @"trash", @{ @"path": file, @"expectedIdentity": @"" }) isEqual:@"E_INVALID_ARGUMENT"]);
  assert(call(module, @"trash", @{ @"path": file, @"expectedIdentity": @"other" }) && [fm fileExistsAtPath:file]);
  puts("Module watches passed");
} }
