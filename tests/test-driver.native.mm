#import <AppKit/AppKit.h>
#import "SparkTestDriver.h"
#include <atomic>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <unistd.h>

// Usage: test-driver <mode> <parent>. Each mode is one app launch with a fresh run directory in <parent>.
static NSString *directory;
static NSMutableArray<NSURL *> *openedURLs;
static BOOL terminateRequested = NO;
static std::atomic<bool> mounting{false};
static NSDictionary *probeFrame; // waitFor's frame for probe-layer: points from the top-left of the captured frame view.
static const char *token = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

@interface Delegate : NSObject <NSApplicationDelegate>
@end
@implementation Delegate
- (void)application:(NSApplication *)application openURLs:(NSArray<NSURL *> *)urls { [openedURLs addObjectsFromArray:urls]; }
- (NSApplicationTerminateReply)applicationShouldTerminate:(NSApplication *)sender { terminateRequested = YES; return NSTerminateCancel; }
@end
@interface PointerWindow : NSWindow
@property BOOL shrinkOnOrder;
@end
@implementation PointerWindow
- (void)makeKeyAndOrderFront:(id)sender {
  [super makeKeyAndOrderFront:sender];
  if (self.shrinkOnOrder) { self.shrinkOnOrder = NO; [self setContentSize:NSMakeSize(200, 300)]; }
}
@end
@interface DrawnView : NSView
@end
@implementation DrawnView
- (void)drawRect:(NSRect)rect { [NSColor.greenColor setFill]; NSRectFill(self.bounds); }
@end

// Interaction mode: an RN-like touch handler (a gesture recognizer on a view that does not accept first mouse unless told
// to), a paragraph with its own text view, a key-handling first responder, and a menu bar with a lifecycle delegate.
@interface Counter : NSObject <NSMenuDelegate>
@property NSMutableArray<NSString *> *log;
@end
@implementation Counter
- (void)act:(id)sender { [self.log addObject:[@"action " stringByAppendingString:[sender respondsToSelector:@selector(title)] ? [sender title] : @"?"]]; }
- (void)menuNeedsUpdate:(NSMenu *)menu { [self.log addObject:[@"update " stringByAppendingString:menu.title]]; }
- (void)menuWillOpen:(NSMenu *)menu { [self.log addObject:[@"open " stringByAppendingString:menu.title]]; }
- (void)menuDidClose:(NSMenu *)menu { [self.log addObject:[@"close " stringByAppendingString:menu.title]]; }
@end
@interface TouchRecognizer : NSGestureRecognizer
@property NSInteger downs, ups;
@end
@implementation TouchRecognizer
- (void)mouseDown:(NSEvent *)event { [super mouseDown:event]; self.downs++; self.state = NSGestureRecognizerStateBegan; }
- (void)mouseUp:(NSEvent *)event { [super mouseUp:event]; self.ups++; self.state = NSGestureRecognizerStateEnded; }
@end
@interface TouchView : NSView
@property BOOL acceptsFirstMouse;
@property NSInteger keys;
@end
@implementation TouchView
- (BOOL)acceptsFirstMouse:(NSEvent *)event { return self.acceptsFirstMouse; }
- (BOOL)acceptsFirstResponder { return YES; }
- (void)keyDown:(NSEvent *)event { self.keys++; }
@end
@interface FlippedView : NSView
@end
@implementation FlippedView
- (BOOL)isFlipped { return YES; }
@end
@interface ParagraphView : NSView
@property NSAttributedString *attributedText;
@end
@implementation ParagraphView
@end

// Two empty rows in a source list, the style the Sidebar uses; the first is selected.
@interface SourceList : NSObject <NSTableViewDataSource, NSTableViewDelegate>
@end
@implementation SourceList
- (NSInteger)numberOfRowsInTableView:(NSTableView *)tableView { return 2; }
- (NSView *)tableView:(NSTableView *)tableView viewForTableColumn:(NSTableColumn *)column row:(NSInteger)row { return nil; }
@end
static SourceList *sourceList;
static NSTableView *selectionTable;

static void Check(BOOL condition, NSString *message) {
  if (!condition) { fprintf(stderr, "FAILED: %s\n", message.UTF8String); exit(1); }
}
static void Pump(BOOL (^done)(void), NSTimeInterval timeout) {
  NSDate *deadline = [NSDate dateWithTimeIntervalSinceNow:timeout];
  while (!done() && deadline.timeIntervalSinceNow > 0) [NSRunLoop.mainRunLoop runMode:NSDefaultRunLoopMode beforeDate:[NSDate dateWithTimeIntervalSinceNow:0.01]];
}
static void PrepareDirectory(const char *parent, mode_t directoryMode, mode_t tokenMode) {
  char path[PATH_MAX];
  snprintf(path, sizeof path, "%s/run-XXXXXX", parent);
  Check(mkdtemp(path) != NULL, @"mkdtemp");
  directory = @(path);
  NSString *file = [directory stringByAppendingPathComponent:@"token"];
  int fd = open(file.fileSystemRepresentation, O_WRONLY | O_CREAT | O_EXCL, 0600);
  Check(fd >= 0 && write(fd, token, strlen(token)) == (ssize_t)strlen(token) && close(fd) == 0, @"token");
  chmod(file.fileSystemRepresentation, tokenMode);
  chmod(path, directoryMode);
  setenv("SPARK_TEST_DRIVER_DIR", path, 1);
}
static int Connect(void) {
  struct sockaddr_un address = {};
  address.sun_family = AF_UNIX;
  strlcpy(address.sun_path, [directory stringByAppendingPathComponent:@"driver.sock"].fileSystemRepresentation, sizeof address.sun_path);
  int fd = socket(AF_UNIX, SOCK_STREAM, 0);
  Check(fd >= 0 && connect(fd, (struct sockaddr *)&address, sizeof address) == 0, @"connect");
  return fd;
}
static void SendRaw(int fd, NSString *text) {
  const char *bytes = text.UTF8String;
  Check(send(fd, bytes, strlen(bytes), 0) == (ssize_t)strlen(bytes), @"send");
}
static NSMutableData *pending;
static NSDictionary *Receive(int fd) {
  for (;;) {
    const char *bytes = (const char *)pending.bytes;
    const char *newline = (const char *)memchr(bytes, '\n', pending.length);
    if (newline) {
      NSData *line = [pending subdataWithRange:NSMakeRange(0, newline - bytes)];
      [pending replaceBytesInRange:NSMakeRange(0, newline - bytes + 1) withBytes:NULL length:0];
      return [NSJSONSerialization JSONObjectWithData:line options:0 error:nil];
    }
    char chunk[4096];
    ssize_t count = recv(fd, chunk, sizeof chunk, 0);
    if (count <= 0) return nil;
    [pending appendBytes:chunk length:count];
  }
}
static NSDictionary *Request(int fd, NSDictionary *request) {
  static int next = 0;
  NSMutableDictionary *message = [request mutableCopy];
  message[@"id"] = @(++next);
  NSData *data = [NSJSONSerialization dataWithJSONObject:message options:0 error:nil];
  SendRaw(fd, [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding]);
  SendRaw(fd, @"\n");
  NSDictionary *reply = Receive(fd);
  Check([reply[@"id"] isEqual:message[@"id"]], [NSString stringWithFormat:@"reply id for %@: %@", request, reply]);
  return reply;
}
static NSString *Code(NSDictionary *reply) { return reply[@"error"][@"code"]; }
static void Client(void (^body)(void)) { [NSThread detachNewThreadWithBlock:body]; }

static NSWindow *MakeWindow(void) {
  NSWindow *window = [[PointerWindow alloc] initWithContentRect:NSMakeRect(0, 0, 400, 300)
    styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskClosable backing:NSBackingStoreBuffered defer:NO];
  window.identifier = @"spark.main"; window.title = @"Probe"; window.releasedWhenClosed = NO;
  NSView *content = [[NSView alloc] initWithFrame:NSMakeRect(0, 0, 400, 300)];
  content.wantsLayer = YES; content.layer.backgroundColor = NSColor.whiteColor.CGColor;
  // Each region samples one rendering path, top-left to bottom-right (AppKit is y-up).
  NSView *layerColor = [[NSView alloc] initWithFrame:NSMakeRect(0, 200, 100, 100)];
  layerColor.wantsLayer = YES; layerColor.layer.backgroundColor = NSColor.redColor.CGColor;
  layerColor.accessibilityIdentifier = @"probe-layer";
  DrawnView *drawn = [[DrawnView alloc] initWithFrame:NSMakeRect(100, 200, 100, 100)];
  NSView *image = [[NSView alloc] initWithFrame:NSMakeRect(200, 200, 100, 100)];
  image.wantsLayer = YES;
  NSImage *blue = [NSImage imageWithSize:NSMakeSize(10, 10) flipped:NO drawingHandler:^BOOL(NSRect rect) { [NSColor.blueColor setFill]; NSRectFill(rect); return YES; }];
  image.layer.contents = (__bridge id)[blue CGImageForProposedRect:NULL context:nil hints:nil];
  NSVisualEffectView *effect = [[NSVisualEffectView alloc] initWithFrame:NSMakeRect(300, 200, 100, 100)];
  effect.material = NSVisualEffectMaterialHUDWindow; effect.blendingMode = NSVisualEffectBlendingModeBehindWindow; effect.state = NSVisualEffectStateActive;
  NSButton *button = [NSButton buttonWithTitle:@"Native button" target:nil action:nil];
  button.frame = NSMakeRect(20, 100, 160, 32);
  NSTextField *label = [NSTextField labelWithString:@"Label"];
  label.frame = NSMakeRect(220, 100, 160, 32); label.font = [NSFont systemFontOfSize:28];
  sourceList = [SourceList new];
  selectionTable = [NSTableView new];
  selectionTable.style = NSTableViewStyleSourceList; selectionTable.headerView = nil; selectionTable.rowHeight = 28;
  selectionTable.dataSource = sourceList; selectionTable.delegate = sourceList;
  [selectionTable addTableColumn:[[NSTableColumn alloc] initWithIdentifier:@"column"]];
  NSScrollView *list = [[NSScrollView alloc] initWithFrame:NSMakeRect(0, 0, 400, 90)];
  list.documentView = selectionTable; list.drawsBackground = NO;
  for (NSView *view in @[layerColor, drawn, image, effect, button, label, list]) [content addSubview:view];
  window.contentView = content;
  [selectionTable reloadData];
  [selectionTable selectRowIndexes:[NSIndexSet indexSetWithIndex:0] byExtendingSelection:NO];
  return window;
}
// Samples the center of a content-view rect (points, y-up) in a PNG written by the driver.
static NSColor *Sample(NSString *file, NSRect rect, NSWindow *window) {
  NSBitmapImageRep *rep = [[NSBitmapImageRep imageRepWithData:[NSData dataWithContentsOfFile:[directory stringByAppendingPathComponent:file]]]
    bitmapImageRepByConvertingToColorSpace:NSColorSpace.sRGBColorSpace renderingIntent:NSColorRenderingIntentDefault];
  CGFloat scale = rep.pixelsWide / window.frame.size.width;
  NSPoint center = [window.contentView convertPoint:NSMakePoint(NSMidX(rect), NSMidY(rect)) toView:nil];
  NSInteger x = lround(center.x * scale), y = lround((window.frame.size.height - center.y) * scale);
  return [rep colorAtX:x y:y];
}
// Samples a point given in captured-frame points from the top-left, as waitFor reports frames.
static NSColor *SampleTopLeft(NSString *file, CGFloat x, CGFloat y, CGFloat scale) {
  NSBitmapImageRep *rep = [[NSBitmapImageRep imageRepWithData:[NSData dataWithContentsOfFile:[directory stringByAppendingPathComponent:file]]]
    bitmapImageRepByConvertingToColorSpace:NSColorSpace.sRGBColorSpace renderingIntent:NSColorRenderingIntentDefault];
  return [rep colorAtX:lround(x * scale) y:lround(y * scale)];
}
static BOOL Near(NSColor *color, CGFloat r, CGFloat g, CGFloat b) {
  return fabs(color.redComponent - r) < 0.1 && fabs(color.greenComponent - g) < 0.1 && fabs(color.blueComponent - b) < 0.1;
}
static NSString *Describe(NSColor *color) { return [NSString stringWithFormat:@"%.2f,%.2f,%.2f", color.redComponent, color.greenComponent, color.blueComponent]; }

int main(int argc, char **argv) { @autoreleasepool {
  NSString *mode = argc > 1 ? @(argv[1]) : @"";
  openedURLs = [NSMutableArray new]; pending = [NSMutableData new];
  [NSApplication sharedApplication];
  Delegate *delegate = [Delegate new]; NSApp.delegate = delegate;
  if ([mode isEqual:@"inert"]) {
    unsetenv("SPARK_TEST_DRIVER_DIR");
    Check(!SparkTestDriverStart() && !SparkTestDriverActive(), @"driver starts without the runner");
    puts("inert passed"); return 0;
  }
  if ([mode isEqual:@"refuse-directory"]) { PrepareDirectory(argv[2], 0755, 0600); SparkTestDriverStart(); return 0; }
  if ([mode isEqual:@"refuse-token"]) { PrepareDirectory(argv[2], 0700, 0644); SparkTestDriverStart(); return 0; }
  PrepareDirectory(argv[2], 0700, 0600);
  NSWindow *window = MakeWindow();
  Check(SparkTestDriverStart() && SparkTestDriverActive(), @"driver start");
  // Optional modules add commands; built-in and duplicate names are refused.
  SparkTestDriverRegisterCommand(@"echo", ^(NSDictionary *request, SparkTestDriverReply reply) { reply(@{ @"ok": @YES, @"echo": request[@"value"] ?: NSNull.null }); });
  for (NSString *taken in @[@"ping", @"openFile", @"pointerEvents", @"restorePointer", @"echo"]) {
    BOOL refused = NO;
    @try { SparkTestDriverRegisterCommand(taken, ^(NSDictionary *, SparkTestDriverReply reply) { reply(@{ @"ok": @NO }); }); } @catch (NSException *) { refused = YES; }
    Check(refused, [NSString stringWithFormat:@"%@ cannot be registered twice", taken]);
  }
  SparkTestDriverDidMount(); // The host's first UI mount.
  Check(!getenv("SPARK_TEST_DRIVER_DIR"), @"driver mode is not inherited by child processes");
  Check(access([directory stringByAppendingPathComponent:@"token"].fileSystemRepresentation, F_OK) != 0, @"token is one-time");
  struct stat info;
  Check(lstat([directory stringByAppendingPathComponent:@"driver.sock"].fileSystemRepresentation, &info) == 0 && S_ISSOCK(info.st_mode) && (info.st_mode & 0777) == 0600, @"socket is 0600");
  Check(NSApp.activationPolicy == NSApplicationActivationPolicyProhibited, @"driver mode cannot activate");
  __block BOOL finished = NO;

  if ([mode isEqual:@"auth"]) Client(^{
    int fd = Connect();
    SendRaw(fd, @"{\"token\":\"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdeX\"}\n");
    Check([Code(Receive(fd)) isEqual:@"E_AUTH"], @"wrong token is rejected");
    Check(Receive(fd) == nil, @"rejected client is disconnected");
    finished = YES;
  });
  else if ([mode isEqual:@"disconnect"]) Client(^{
    int fd = Connect();
    SendRaw(fd, [NSString stringWithFormat:@"{\"token\":\"%s\"}\n", token]);
    Check([Receive(fd)[@"ok"] boolValue], @"authenticated");
    // The reply arrives after the client is gone: SO_NOSIGPIPE must keep the app alive.
    SendRaw(fd, @"{\"id\":1,\"command\":\"waitFor\",\"testID\":\"missing\",\"timeoutMs\":300}\n");
    close(fd);
    finished = YES;
  });
  else if ([mode isEqual:@"pointer-disconnect"]) Client(^{
    int fd = Connect();
    SendRaw(fd, [NSString stringWithFormat:@"{\"token\":\"%s\"}\n", token]);
    Check([Receive(fd)[@"ok"] boolValue], @"authenticated");
    if (NSScreen.screens.count)
      Check([Request(fd, @{ @"command": @"pointerEvents", @"window": @"main", @"x": @50, @"y": @60 })[@"ok"] boolValue], @"pointer before disconnect");
    close(fd);
    finished = YES;
  });
  else if ([mode isEqual:@"reload"]) Client(^{
    int fd = Connect();
    SendRaw(fd, [NSString stringWithFormat:@"{\"token\":\"%s\"}\n", token]);
    Check([Receive(fd)[@"ok"] boolValue], @"authenticated");
    NSString *url = @"spark-ks://reloaded";
    Check([Request(fd, @{ @"command": @"navigate", @"url": url })[@"ok"] boolValue], @"pre-reload UI is ready");
    dispatch_sync(dispatch_get_main_queue(), ^{ SparkTestDriverDidReload(); });
    Check([Code(Request(fd, @{ @"command": @"navigate", @"url": url, @"timeoutMs": @100 })) isEqual:@"E_TIMEOUT"],
      @"navigate after reload waits for a new mount");
    dispatch_sync(dispatch_get_main_queue(), ^{ SparkTestDriverDidMount(); });
    Check([Request(fd, @{ @"command": @"navigate", @"url": url, @"timeoutMs": @2000 })[@"ok"] boolValue], @"navigate after a new mount");
    Check([Request(fd, @{ @"command": @"quit" })[@"ok"] boolValue], @"quit");
    finished = YES;
    close(fd);
  });
  else if ([mode isEqual:@"session"]) Client(^{
    int fd = Connect();
    // Split writes exercise partial reads on the accepted socket.
    SendRaw(fd, [NSString stringWithFormat:@"{\"token\":\"%.10s", token]);
    usleep(100000);
    SendRaw(fd, [NSString stringWithFormat:@"%s\"}\n", token + 10]);
    NSDictionary *hello = Receive(fd);
    Check([hello[@"ok"] boolValue] && [hello[@"protocol"] isEqual:@1], @"authenticated");
    Check([Request(fd, @{ @"command": @"ping" })[@"ok"] boolValue], @"ping");
    Check([Code(Request(fd, @{ @"command": @"fly" })) isEqual:@"E_UNKNOWN_COMMAND"], @"unknown command");
    Check([Code(Request(fd, @{ @"command": @"pointerEvents", @"window": @"id:missing", @"x": @10, @"y": @20 })) isEqual:@"E_NO_WINDOW"], @"pointer requires an existing window");
    Check([Request(fd, @{ @"command": @"navigate", @"url": @"spark-ks://windows/frame" })[@"ok"] boolValue], @"navigate");
    Check([Code(Request(fd, @{ @"command": @"navigate", @"url": @"file:///etc/hosts" })) isEqual:@"E_INVALID_ARGUMENT"], @"file URLs are not navigation");
    Check([Request(fd, @{ @"command": @"openFile", @"path": @"/etc/hosts" })[@"ok"] boolValue], @"openFile");
    Check([Code(Request(fd, @{ @"command": @"openFile", @"path": @"etc/hosts" })) isEqual:@"E_INVALID_ARGUMENT"], @"openFile needs an absolute path");
    Check([Code(Request(fd, @{ @"command": @"openFile", @"path": @"/etc/spark-driver-missing" })) isEqual:@"E_NOT_FOUND"], @"openFile needs an existing file");
    NSDictionary *found = Request(fd, @{ @"command": @"waitFor", @"testID": @"probe-layer" });
    Check([found[@"ok"] boolValue] && [found[@"frame"][@"width"] isEqual:@100] && [found[@"window"] isEqual:@"spark.main"], @"waitFor finds an existing view");
    probeFrame = found[@"frame"];
    Check([Code(Request(fd, @{ @"command": @"waitFor", @"testID": @"missing", @"timeoutMs": @100 })) isEqual:@"E_TIMEOUT"], @"waitFor times out");
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 200 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
      NSView *late = [[NSView alloc] initWithFrame:NSMakeRect(0, 0, 10, 10)]; late.accessibilityIdentifier = @"late";
      [window.contentView addSubview:late];
    });
    Check([Request(fd, @{ @"command": @"waitFor", @"testID": @"late", @"timeoutMs": @2000 })[@"ok"] boolValue], @"waitFor sees views mounted later");
    dispatch_sync(dispatch_get_main_queue(), ^{ NSApp.appearance = [NSAppearance appearanceNamed:NSAppearanceNameAqua]; });
    NSDictionary *light = Request(fd, @{ @"command": @"setAppAppearance", @"appearance": @"light" });
    Check([light[@"ok"] boolValue] && [light[@"changed"] isEqual:@NO], @"an unchanged appearance replies at once");
    Check([Code(Request(fd, @{ @"command": @"setAppAppearance", @"appearance": @"dark", @"timeoutMs": @200 })) isEqual:@"E_TIMEOUT"], @"an appearance change with no UI update fails");
    dispatch_sync(dispatch_get_main_queue(), ^{ NSApp.appearance = [NSAppearance appearanceNamed:NSAppearanceNameAqua]; });
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 100 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{ SparkTestDriverDidMount(); });
    NSDictionary *dark = Request(fd, @{ @"command": @"setAppAppearance", @"appearance": @"dark" });
    Check([dark[@"ok"] boolValue] && [dark[@"changed"] boolValue], @"dark appearance waits for the UI update");
    Request(fd, @{ @"command": @"setAppAppearance", @"appearance": @"light", @"timeoutMs": @0 });
    // Captures wait for mounts to settle.
    // While mounting, every main run-loop pass records a mount before the driver's checks run, so a
    // stalled or late timer on a loaded runner cannot open a settle window.
    mounting = true;
    dispatch_sync(dispatch_get_main_queue(), ^{
      SparkTestDriverDidMount();
      CFRunLoopObserverRef mounts = CFRunLoopObserverCreateWithHandler(NULL, kCFRunLoopAllActivities, true, 0, ^(CFRunLoopObserverRef, CFRunLoopActivity) { if (mounting) SparkTestDriverDidMount(); });
      CFRunLoopAddObserver(CFRunLoopGetMain(), mounts, kCFRunLoopCommonModes);
      CFRelease(mounts);
    });
    Check([Code(Request(fd, @{ @"command": @"capture", @"window": @"main", @"name": @"busy", @"timeoutMs": @200 })) isEqual:@"E_NOT_SETTLED"], @"capture waits for mounts to settle");
    Check([Code(Request(fd, @{ @"command": @"pointerEvents", @"window": @"main", @"x": @50, @"y": @60, @"timeoutMs": @200 })) isEqual:@"E_NOT_SETTLED"], @"pointer input waits for mounts and gesture attachment to settle");
    Check(!window.isVisible && NSApp.activationPolicy == NSApplicationActivationPolicyProhibited, @"unsettled pointer input never shows or activates the app");
    Check([Code(Request(fd, @{ @"command": @"pointerEvents", @"window": @"id:missing", @"x": @10, @"y": @20, @"timeoutMs": @200 })) isEqual:@"E_NO_WINDOW"], @"pointer resolves its window before waiting");
    Check([Code(Request(fd, @{ @"command": @"pointerEvents", @"window": @"main", @"x": @"bad", @"y": @20, @"timeoutMs": @200 })) isEqual:@"E_INVALID_ARGUMENT"], @"pointer validates its point before waiting");
    mounting = false;
    NSDictionary *capture = Request(fd, @{ @"command": @"capture", @"window": @"main", @"name": @"cache" });
    Check([capture[@"ok"] boolValue] && [capture[@"file"] isEqual:@"cache.png"], [NSString stringWithFormat:@"capture %@", capture]);
    Check([capture[@"scale"] doubleValue] == 2, @"captures use the golden scale on every display");
    Check([capture[@"width"] doubleValue] == window.frame.size.width * [capture[@"scale"] doubleValue], @"capture covers the window frame including the title bar");
    struct stat file;
    Check(stat([directory stringByAppendingPathComponent:@"cache.png"].fileSystemRepresentation, &file) == 0 && (file.st_mode & 0777) == 0600, @"capture is private");
    Check([Code(Request(fd, @{ @"command": @"capture", @"window": @"main", @"name": @"cache" })) isEqual:@"E_IO"], @"captures never overwrite");
    Check([Code(Request(fd, @{ @"command": @"capture", @"window": @"main", @"name": @"../escape" })) isEqual:@"E_INVALID_ARGUMENT"], @"capture names cannot leave the run directory");
    Check([Code(Request(fd, @{ @"command": @"capture", @"window": @"key", @"name": @"key" })) isEqual:@"E_NO_WINDOW"], @"driver-mode apps have no key window");
    Check([Code(Request(fd, @{ @"command": @"capture", @"window": @"id:nope", @"name": @"nope" })) isEqual:@"E_NO_WINDOW"], @"unknown windows fail");
    NSDictionary *byTitle = Request(fd, @{ @"command": @"capture", @"window": @"title:Probe", @"name": @"title" });
    Check([byTitle[@"ok"] boolValue], @"capture by title");
    // Two requests in one write are answered in order.
    SendRaw(fd, @"{\"id\":\"a\",\"command\":\"ping\"}\n{\"id\":\"b\",\"command\":\"ping\"}\n");
    Check([Receive(fd)[@"id"] isEqual:@"a"] && [Receive(fd)[@"id"] isEqual:@"b"], @"pipelined requests");
    if (NSScreen.screens.count) {
      dispatch_sync(dispatch_get_main_queue(), ^{
        [window setFrameOrigin:NSMakePoint(100, 150)];
      });
      NSWindowAnimationBehavior animation = window.animationBehavior;
      int64_t previousNumber = 0;
      for (int tap = 0; tap < 2; tap++) {
        NSDictionary *pointer = Request(fd, @{ @"command": @"pointerEvents", @"window": @"main", @"x": @50, @"y": @60 });
        Check([pointer[@"ok"] boolValue], [NSString stringWithFormat:@"pointer window geometry: %@", pointer]);
        int64_t downNumber = 0;
        for (NSString *key in @[@"down", @"up"]) {
          NSData *data = [[NSData alloc] initWithBase64EncodedString:pointer[key] options:0];
          CGEventRef event = CGEventCreateFromData(NULL, (__bridge CFDataRef)data);
          Check(event != NULL, @"pointer event data decodes");
          NSEvent *mouse = [NSEvent eventWithCGEvent:event];
          CGPoint screen = CGEventGetLocation(event);
          Check(mouse.windowNumber == window.windowNumber && fabs(mouse.locationInWindow.x - 50) < 1 && fabs(mouse.locationInWindow.y - (NSHeight(window.frame) - 60)) < 1, [NSString stringWithFormat:@"encoded events preserve the window and AppKit-local hit point: %@ global=%@ frame=%@", NSStringFromPoint(mouse.locationInWindow), NSStringFromPoint(NSPointFromCGPoint(screen)), NSStringFromRect(window.frame)]);
          Check(fabs(screen.x - (NSMinX(window.frame) + 50)) < 0.1 && fabs(screen.y - (NSMaxY(NSScreen.screens.firstObject.frame) - NSMaxY(window.frame) + 60)) < 0.1, @"encoded events preserve Quartz screen coordinates");
          Check(CGEventGetType(event) == ([key isEqual:@"down"] ? kCGEventLeftMouseDown : kCGEventLeftMouseUp), @"pointer encodes mouse down then up");
          int64_t number = CGEventGetIntegerValueField(event, kCGMouseEventNumber);
          if ([key isEqual:@"down"]) {
            Check(number > previousNumber, @"each tap gets a monotonic event number");
            downNumber = number;
          } else Check(number == downNumber, @"down and up share kCGMouseEventNumber after serialization");
          CFRelease(event);
        }
        previousNumber = downNumber;
        Check([pointer[@"pid"] intValue] == getpid(), @"pointer events target the owning process");
        Check(window.isVisible, @"pointerEvents explicitly shows the hidden window");
      }
      mounting = true;
      dispatch_sync(dispatch_get_main_queue(), ^{ SparkTestDriverDidMount(); });
      Check([Request(fd, @{ @"command": @"pointerEvents", @"window": @"main", @"x": @50, @"y": @60, @"timeoutMs": @0 })[@"ok"] boolValue], @"a zero timeout prepares pointer input without waiting to settle");
      mounting = false;
      for (id x in @[@-1, @400, @"bad", NSNull.null])
        Check([Code(Request(fd, @{ @"command": @"pointerEvents", @"window": @"main", @"x": x, @"y": @20 })) isEqual:@"E_INVALID_ARGUMENT"], @"pointer coordinates must be inside the frame");
      dispatch_sync(dispatch_get_main_queue(), ^{ ((PointerWindow *)window).shrinkOnOrder = YES; });
      Check([Code(Request(fd, @{ @"command": @"pointerEvents", @"window": @"main", @"x": @350, @"y": @20 })) isEqual:@"E_INVALID_ARGUMENT"], @"pointer bounds use geometry after ordering and layout");
      dispatch_sync(dispatch_get_main_queue(), ^{ [window setContentSize:NSMakeSize(400, 300)]; });
      Check([Request(fd, @{ @"command": @"restorePointer" })[@"ok"] boolValue], @"restore pointer state");
      dispatch_sync(dispatch_get_main_queue(), ^{
        Check(!window.isVisible && !NSApp.keyWindow, @"pointer cleanup hides the window");
        Check(NSApp.activationPolicy == NSApplicationActivationPolicyProhibited, @"pointer cleanup restores prohibited activation");
        Check(window.animationBehavior == animation, @"pointer cleanup restores animation");
      });
      Check([Request(fd, @{ @"command": @"restorePointer" })[@"ok"] boolValue], @"pointer cleanup is idempotent");
    } else puts("pointer geometry skipped: no display");
    Check([Request(fd, @{ @"command": @"quit" })[@"ok"] boolValue], @"quit");
    Check(Receive(fd) == nil, @"quit ends the session");
    finished = YES;
  });
  else if ([mode isEqual:@"interaction"]) {
    Counter *counter = [Counter new];
    counter.log = [NSMutableArray new];
    NSButton *button = nil;
    for (NSView *view in window.contentView.subviews) if ([view isKindOfClass:NSButton.class]) button = (NSButton *)view;
    // A Spark Button: the React Native view and its NSButton carry the same testID.
    NSView *wrapper = [[NSView alloc] initWithFrame:button.frame];
    wrapper.accessibilityIdentifier = @"native-button";
    [button removeFromSuperview];
    button.frame = wrapper.bounds;
    [wrapper addSubview:button];
    [window.contentView addSubview:wrapper];
    button.target = counter; button.action = @selector(act:); button.accessibilityIdentifier = @"native-button";
    TouchView *touch = [[TouchView alloc] initWithFrame:NSMakeRect(20, 20, 160, 60)];
    touch.accessibilityIdentifier = @"touch";
    TouchRecognizer *recognizer = [TouchRecognizer new];
    [touch addGestureRecognizer:recognizer];
    ParagraphView *paragraph = [[ParagraphView alloc] initWithFrame:NSMakeRect(220, 20, 160, 30)];
    paragraph.accessibilityIdentifier = @"paragraph";
    paragraph.attributedText = [[NSAttributedString alloc] initWithString:@"Menu ready"];
    NSTextView *selectable = [[NSTextView alloc] initWithFrame:paragraph.bounds];
    selectable.string = @"Menu ready";
    [paragraph addSubview:selectable];
    NSScrollView *scroller = [[NSScrollView alloc] initWithFrame:NSMakeRect(220, 55, 160, 40)];
    scroller.accessibilityIdentifier = @"scroller";
    NSView *document = [[FlippedView alloc] initWithFrame:NSMakeRect(0, 0, 160, 2000)]; // React Native content is flipped.
    scroller.documentView = document;
    NSButton *deep = [NSButton buttonWithTitle:@"Deep" target:counter action:@selector(act:)];
    deep.frame = NSMakeRect(10, 1500, 100, 24);
    deep.accessibilityIdentifier = @"deep-button";
    [document addSubview:deep];
    for (NSView *view in @[touch, paragraph, scroller]) [window.contentView addSubview:view];
    [window makeFirstResponder:touch];

    NSMenu *bar = [[NSMenu alloc] initWithTitle:@"Main"], *app = [[NSMenu alloc] initWithTitle:@"Probe"], *audit = [[NSMenu alloc] initWithTitle:@"Audit"], *help = [[NSMenu alloc] initWithTitle:@"Help"];
    audit.delegate = counter;
    [bar addItemWithTitle:@"Probe" action:nil keyEquivalent:@""].submenu = app;
    [bar addItemWithTitle:@"Audit" action:nil keyEquivalent:@""].submenu = audit;
    [bar addItemWithTitle:@"Help" action:nil keyEquivalent:@""].submenu = help;
    NSMenuItem *closeItem = [audit addItemWithTitle:@"Close Sample" action:@selector(act:) keyEquivalent:@"J"];
    closeItem.keyEquivalentModifierMask = NSEventModifierFlagCommand | NSEventModifierFlagShift;
    NSMenuItem *all = [audit addItemWithTitle:@"Close All Samples" action:@selector(act:) keyEquivalent:@"J"];
    all.keyEquivalentModifierMask = NSEventModifierFlagCommand | NSEventModifierFlagShift | NSEventModifierFlagOption; all.alternate = YES;
    [audit addItemWithTitle:@"Mixed selection" action:@selector(act:) keyEquivalent:@""].state = NSControlStateValueMixed;
    [audit addItemWithTitle:@"Hidden sample" action:@selector(act:) keyEquivalent:@""].hidden = YES;
    [audit addItemWithTitle:@"Disabled sample" action:@selector(missing:) keyEquivalent:@""];
    [help addItemWithTitle:@"Menu Audit Guide" action:@selector(act:) keyEquivalent:@""];
    for (NSMenu *menu in @[audit, help]) for (NSMenuItem *item in menu.itemArray) item.target = item.action == @selector(act:) ? counter : nil;
    NSApp.mainMenu = bar;
    NSApp.helpMenu = help;

    Client(^{
      int fd = Connect();
      SendRaw(fd, [NSString stringWithFormat:@"{\"token\":\"%s\"}\n", token]);
      Check([Receive(fd)[@"ok"] boolValue], @"authenticated");
      NSDictionary *(^find)(NSArray *, NSString *, id) = ^NSDictionary *(NSArray *elements, NSString *key, id value) {
        for (NSDictionary *element in elements) if ([element[key] isEqual:value]) return element;
        return nil;
      };
      NSDictionary *snapshot = Request(fd, @{ @"command": @"elements" });
      NSArray *elements = snapshot[@"elements"];
      NSDictionary *main = snapshot[@"windows"][0];
      Check([main[@"id"] isEqual:@"spark.main"] && [main[@"main"] boolValue] && ![main[@"visible"] boolValue] && ![main[@"key"] boolValue], [NSString stringWithFormat:@"the hidden main window is listed: %@", snapshot[@"windows"]]);
      NSDictionary *paragraphElement = find(elements, @"id", @"paragraph");
      Check([paragraphElement[@"text"] isEqual:@"Menu ready"], @"a paragraph's attributed text is its text");
      NSUInteger readies = 0;
      for (NSDictionary *element in elements) if ([element[@"text"] isEqual:@"Menu ready"]) readies++;
      Check(readies == 1, @"a paragraph's own text view does not repeat its text");
      NSDictionary *buttonElement = find(elements, @"id", @"native-button");
      NSArray *ids = [elements filteredArrayUsingPredicate:[NSPredicate predicateWithFormat:@"id == 'native-button'"]];
      NSDictionary *control = find(elements, @"text", @"Native button");
      Check(ids.count == 1 && !buttonElement[@"text"], [NSString stringWithFormat:@"a testID repeated inside its view is one element: %@", ids]);
      Check([control[@"role"] isEqual:@"button"] && [control[@"parent"] isEqual:buttonElement[@"key"]], [NSString stringWithFormat:@"native controls have roles and titles under their testID: %@", control]);
      NSDictionary *auditBar = find(elements, @"label", @"Audit");
      Check([auditBar[@"role"] isEqual:@"menuBarItem"] && [auditBar[@"path"] isEqual:@[@"Audit"]], @"menu bar items are elements with their path");
      Check(!find(elements, @"role", @"menuItem"), @"closed menus list no items");
      NSDictionary *(^at)(NSDictionary *, NSString *, NSDictionary *) = ^NSDictionary *(NSDictionary *element, NSString *command, NSDictionary *extra) {
        NSDictionary *frame = element[@"frame"];
        NSMutableDictionary *request = [@{ @"command": command, @"window": element[@"window"],
          @"x": @([frame[@"x"] doubleValue] + [frame[@"width"] doubleValue] / 2), @"y": @([frame[@"y"] doubleValue] + [frame[@"height"] doubleValue] / 2) } mutableCopy];
        [request addEntriesFromDictionary:extra];
        return Request(fd, request);
      };
      Check([Request(fd, @{ @"command": @"settle", @"timeoutMs": @1000 })[@"settled"] boolValue], @"settle waits for mounts");
      if (NSScreen.screens.count) {
        NSDictionary *pressed = at(buttonElement, @"press", @{});
        Check([pressed[@"ok"] boolValue], [NSString stringWithFormat:@"press a native button: %@", pressed]);
        dispatch_sync(dispatch_get_main_queue(), ^{
          Check([counter.log containsObject:@"action Native button"], [NSString stringWithFormat:@"a press runs the button's tracking and action: %@", counter.log]);
          Check(!window.isVisible && !NSApp.isActive && !NSApp.keyWindow && NSApp.activationPolicy == NSApplicationActivationPolicyProhibited, @"a press never shows, activates or keys the app");
          Check(window.alphaValue == 1 && !window.ignoresMouseEvents, @"a press restores the window");
        });
        Check([at(find(elements, @"id", @"touch"), @"press", @{})[@"ok"] boolValue], @"press a gesture view");
        dispatch_sync(dispatch_get_main_queue(), ^{
          Check(recognizer.downs == 1 && recognizer.ups == 1, [NSString stringWithFormat:@"the gesture recognizer gets one down and up (%ld, %ld)", (long)recognizer.downs, (long)recognizer.ups]);
          Check(!touch.acceptsFirstMouse, @"first-mouse acceptance is restored");
        });
      } else puts("press skipped: no display");
      for (id x in @[@-1, @"bad", @100000])
        Check([Code(Request(fd, @{ @"command": @"press", @"window": @"spark.main", @"x": x, @"y": @20 })) isEqual:@"E_INVALID_ARGUMENT"], @"press points must be inside the window");
      Check([Code(Request(fd, @{ @"command": @"press", @"window": @"nope", @"x": @1, @"y": @1 })) isEqual:@"E_NO_WINDOW"], @"press needs a listed window");
      __block CGFloat before = 0, after = 0;
      dispatch_sync(dispatch_get_main_queue(), ^{ before = scroller.contentView.bounds.origin.y; });
      Check([at(find(elements, @"id", @"scroller"), @"scroll", @{ @"dx": @0, @"dy": @-500 })[@"ok"] boolValue], @"scroll");
      dispatch_sync(dispatch_get_main_queue(), ^{ after = scroller.contentView.bounds.origin.y; });
      Check(fabs(fabs(after - before) - 500) < 1, [NSString stringWithFormat:@"a scroll wheel delta moves the scroll view at once (%.0f to %.0f)", before, after]);
      if (NSScreen.screens.count) {
        NSDictionary *hidden = find(Request(fd, @{ @"command": @"elements" })[@"elements"], @"id", @"deep-button");
        Check([Code(at(hidden, @"press", @{})) isEqual:@"E_INVALID_ARGUMENT"], @"a view scrolled out of its window cannot be pressed");
        Check([Request(fd, @{ @"command": @"reveal", @"window": hidden[@"window"], @"key": hidden[@"key"] })[@"scrolled"] boolValue], @"reveal scrolls the view into its scroll view");
        Check(![Request(fd, @{ @"command": @"reveal", @"window": hidden[@"window"], @"key": hidden[@"key"] })[@"scrolled"] boolValue], @"revealing a visible view changes nothing");
        Check([at(find(Request(fd, @{ @"command": @"elements" })[@"elements"], @"id", @"deep-button"), @"press", @{})[@"ok"] boolValue], @"press the revealed view");
        dispatch_sync(dispatch_get_main_queue(), ^{ Check([counter.log containsObject:@"action Deep"], @"the revealed button acts"); });
      }
      Check([Code(Request(fd, @{ @"command": @"reveal", @"window": @"spark.main", @"key": @"view:0x1" })) isEqual:@"E_NOT_FOUND"], @"reveal needs a live view");
      NSDictionary *escape = Request(fd, @{ @"command": @"key", @"key": @"\u001b", @"modifiers": @0 });
      Check([escape[@"handledBy"] isEqual:@"responder"], @"keys go to the first responder");
      dispatch_sync(dispatch_get_main_queue(), ^{ Check(touch.keys == 1, @"the first responder gets the key"); });
      NSDictionary *chord = Request(fd, @{ @"command": @"key", @"key": @"j", @"modifiers": @(NSEventModifierFlagCommand | NSEventModifierFlagShift | NSEventModifierFlagOption) });
      Check([chord[@"handledBy"] isEqual:@"menu"], [NSString stringWithFormat:@"command chords are menu key equivalents: %@", chord]);
      NSDictionary *item = Request(fd, @{ @"command": @"menuItem", @"path": @[@"Audit", @"Close Sample"] });
      Check([item[@"keyEquivalent"] isEqual:@"J"] && [item[@"modifiers"] unsignedIntegerValue] == (NSEventModifierFlagCommand | NSEventModifierFlagShift) && [item[@"enabled"] boolValue], [NSString stringWithFormat:@"menu item state: %@", item]);
      Check([item[@"alternates"] count] == 1 && [item[@"alternates"][0][@"title"] isEqual:@"Close All Samples"], @"the Option alternate follows its primary");
      Check(![Request(fd, @{ @"command": @"menuItem", @"path": @[@"Audit", @"Disabled sample"] })[@"enabled"] boolValue], @"validation disables an item nobody handles");
      Check([Code(Request(fd, @{ @"command": @"menuItem", @"path": @[@"Audit", @"Nope"] })) isEqual:@"E_NOT_FOUND"], @"unknown items are not found");
      Check([Request(fd, @{ @"command": @"menuOpen", @"path": @[@"Audit"] })[@"ok"] boolValue], @"open a menu");
      NSArray *open = Request(fd, @{ @"command": @"elements" })[@"elements"];
      Check(find(open, @"text", @"Mixed selection") && !find(open, @"text", @"Hidden sample") && !find(open, @"text", @"Close All Samples"), @"an open menu lists its visible primary items");
      Check([Code(Request(fd, @{ @"command": @"key", @"key": @"a", @"modifiers": @0 })) isEqual:@"E_UNSUPPORTED"], @"only Escape works in an open menu");
      Check([Request(fd, @{ @"command": @"key", @"key": @"\u001b", @"modifiers": @0 })[@"handledBy"] isEqual:@"menu"], @"Escape closes the menu");
      Check([Request(fd, @{ @"command": @"menuSelect", @"path": @[@"Audit", @"Close Sample"] })[@"ok"] boolValue], @"choose an item");
      Check([Code(Request(fd, @{ @"command": @"menuSelect", @"path": @[@"Audit", @"Disabled sample"] })) isEqual:@"E_DISABLED"], @"disabled items are not chosen");
      Check([Code(Request(fd, @{ @"command": @"menuSelect", @"path": @[@"Audit", @"Hidden sample"] })) isEqual:@"E_INVALID_ARGUMENT"], @"hidden items are not chosen");
      NSDictionary *search = Request(fd, @{ @"command": @"helpSearch", @"query": @"audit guide" });
      Check([search[@"helpMenu"] isEqual:@"Help"] && [search[@"results"] isEqual:@[@[@"Help", @"Menu Audit Guide"]]], [NSString stringWithFormat:@"Help search: %@", search]);
      Check([Request(fd, @{ @"command": @"menuClose" })[@"closed"] boolValue], @"Help search left the Help menu open");
      dispatch_sync(dispatch_get_main_queue(), ^{
        NSArray *menuLog = [counter.log filteredArrayUsingPredicate:[NSPredicate predicateWithFormat:@"NOT (SELF BEGINSWITH 'action Native') AND NOT (SELF BEGINSWITH 'action Deep') AND NOT (SELF BEGINSWITH 'update Audit')"]];
        Check([menuLog isEqual:@[@"action Close All Samples", @"open Audit", @"close Audit", @"action Close Sample"]], [NSString stringWithFormat:@"menu lifecycle and actions: %@ (all: %@)", menuLog, counter.log]);
      });
      Check([Request(fd, @{ @"command": @"quit" })[@"ok"] boolValue], @"quit");
      finished = YES;
      close(fd);
    });
  }
  else Check(NO, [@"unknown mode " stringByAppendingString:mode]);

  Pump(^{ return (BOOL)(finished && terminateRequested); }, 20);
  Check(finished, @"client finished");
  Check(terminateRequested, @"the app quits when the session ends");
  if ([mode isEqual:@"pointer-disconnect"]) {
    Check(!window.isVisible, @"disconnect hides the pointer window before termination");
    Check(NSApp.activationPolicy == NSApplicationActivationPolicyProhibited, @"disconnect restores activation before termination");
  }
  Pump(^{ return (BOOL)(access([directory stringByAppendingPathComponent:@"driver.sock"].fileSystemRepresentation, F_OK) != 0); }, 2);
  Check(access([directory stringByAppendingPathComponent:@"driver.sock"].fileSystemRepresentation, F_OK) != 0, @"socket is removed");
  if ([mode isEqual:@"reload"]) Check(openedURLs.count == 2, @"timed-out navigation opens nothing");
  if ([mode isEqual:@"session"]) {
    Check(openedURLs.count == 2 && [openedURLs[0].absoluteString isEqual:@"spark-ks://windows/frame"], @"navigate opens the URL through the app delegate");
    Check(openedURLs[1].isFileURL && [openedURLs[1].path isEqual:@"/etc/hosts"], @"openFile opens a file URL through the app delegate");
    // A window that was never shown renders everything drawn in-process.
    Check(Near(Sample(@"cache.png", NSMakeRect(0, 200, 100, 100), window), 1, 0, 0), @"capture renders layer background colors");
    CGFloat scale = [[NSBitmapImageRep imageRepWithData:[NSData dataWithContentsOfFile:[directory stringByAppendingPathComponent:@"cache.png"]]] pixelsWide] / window.frame.size.width;
    NSColor *atFrame = SampleTopLeft(@"cache.png", [probeFrame[@"x"] doubleValue] + 50, [probeFrame[@"y"] doubleValue] + 50, scale);
    Check(Near(atFrame, 1, 0, 0) && [probeFrame[@"y"] doubleValue] < window.frame.size.height - 200 - 100 + 1,
      [NSString stringWithFormat:@"waitFor frames are top-left points of the captured area (%@ sampled %@)", probeFrame, Describe(atFrame)]);
    Check(Near(Sample(@"cache.png", NSMakeRect(100, 200, 100, 100), window), 0, 1, 0), @"capture renders drawRect content");
    Check(Near(Sample(@"cache.png", NSMakeRect(200, 200, 100, 100), window), 0, 0, 1), @"capture renders layer contents");
    // Behind-window blur comes from the window server; in-process it is a flat material color.
    NSColor *vibrancy = Sample(@"cache.png", NSMakeRect(300, 200, 100, 100), window);
    printf("behind-window vibrancy renders as %s\n", Describe(vibrancy).UTF8String);
    // A selected source-list row in a window that is not key: the window server tints its selection material,
    // which in-process drawing renders black; the capture draws the unemphasized selection color instead.
    NSRect selected = [selectionTable convertRect:[selectionTable rectOfRow:0] toView:window.contentView];
    NSColor *selection = Sample(@"cache.png", NSMakeRect(NSMaxX(selected) - 60, NSMinY(selected), 20, NSHeight(selected)), window);
    __block NSColor *unemphasized;
    [[NSAppearance appearanceNamed:NSAppearanceNameAqua] performAsCurrentDrawingAppearance:^{
      unemphasized = [NSColor.unemphasizedSelectedContentBackgroundColor colorUsingColorSpace:NSColorSpace.sRGBColorSpace];
    }];
    Check(Near(selection, unemphasized.redComponent, unemphasized.greenComponent, unemphasized.blueComponent),
      [NSString stringWithFormat:@"a selected source-list row captures in the unemphasized selection color %@, not %@", Describe(unemphasized), Describe(selection)]);
    NSRect unselected = [selectionTable convertRect:[selectionTable rectOfRow:1] toView:window.contentView];
    Check(Near(Sample(@"cache.png", NSMakeRect(NSMaxX(unselected) - 60, NSMinY(unselected), 20, NSHeight(unselected)), window), 1, 1, 1), @"an unselected row stays clear");
    // The capture leaves the selection as it was: its filtered layer visible again and no cover left behind.
    NSMutableArray<CALayer *> *filtered = [NSMutableArray new], *covers = [NSMutableArray new];
    __block void (^walk)(CALayer *);
    void (^visit)(CALayer *) = ^(CALayer *layer) {
      if (layer.compositingFilter) [filtered addObject:layer];
      NSColor *background = layer.backgroundColor ? [[NSColor colorWithCGColor:layer.backgroundColor] colorUsingColorSpace:NSColorSpace.sRGBColorSpace] : nil;
      if (background.alphaComponent > 0.5 && Near(background, unemphasized.redComponent, unemphasized.greenComponent, unemphasized.blueComponent)) [covers addObject:layer];
      for (CALayer *sublayer in layer.sublayers) walk(sublayer);
    };
    walk = visit;
    walk([selectionTable rowViewAtRow:0 makeIfNecessary:NO].layer);
    Check(filtered.count == 1 && !filtered.firstObject.hidden && covers.count == 0, @"the selection material is restored after the capture");
  }
  [NSFileManager.defaultManager removeItemAtPath:directory error:nil];
  printf("%s passed\n", mode.UTF8String);
  return 0;
} }
