#import "SparkTestDriver.h"
#import <CoreGraphics/CoreGraphics.h>
#import <QuartzCore/QuartzCore.h>
#import <objc/message.h>
#include <atomic>
#include <fcntl.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <unistd.h>

// Protocol: newline-delimited JSON over a Unix socket in the run directory. The
// first message is {"token": "..."}; then one request at a time, each answered
// with {"id", "ok", ...} or {"id", "ok": false, "error": {"code", "message"}}.
typedef void (^SparkDriverReply)(NSDictionary *reply);
static BOOL active = NO, ending = NO;
static int directoryFD = -1, listenFD = -1;
static NSString *socketPath;
static NSData *token;
static id activity;
static NSMutableArray<dispatch_block_t> *pointerRestores;
static NSInteger pointerEventNumber = 0;
static std::atomic<bool> authenticated{false};
static CFTimeInterval lastMount = 0;
static const CFTimeInterval SparkSettleInterval = 0.1;
static const NSUInteger SparkMaxMessage = 1 << 20;

static void SparkDriverRefuse(NSString *message) {
  NSLog(@"Spark test driver: %@", message);
  exit(78); // EX_CONFIG: the runner's launch contract was violated.
}
static void SparkDriverTerminate(void) { ending = YES; [NSApp terminate:nil]; }
BOOL SparkTestDriverActive(void) { return active; }
BOOL SparkTestDriverEnding(void) { return ending; }
void SparkTestDriverDidMount(void) { lastMount = CACurrentMediaTime(); }
void SparkTestDriverDidReload(void) { lastMount = 0; }
static NSArray<NSString *> *const SparkBuiltInCommands = @[@"ping", @"navigate", @"openFile", @"waitFor", @"setAppAppearance", @"capture", @"pointerEvents", @"restorePointer", @"quit",
  @"elements", @"settle", @"reveal", @"press", @"scroll", @"key", @"menuItem", @"menuOpen", @"menuClose", @"menuSelect", @"helpSearch"];
static NSMutableDictionary<NSString *, SparkTestDriverHandler> *SparkModuleCommands(void) {
  static NSMutableDictionary *commands;
  static dispatch_once_t once;
  dispatch_once(&once, ^{ commands = [NSMutableDictionary new]; });
  return commands;
}
void SparkTestDriverRegisterCommand(NSString *name, SparkTestDriverHandler handler) {
  NSCAssert(NSThread.isMainThread, @"Driver commands are registered on the main thread");
  if ([SparkBuiltInCommands containsObject:name] || SparkModuleCommands()[name]) [NSException raise:NSInvalidArgumentException format:@"Driver command %@ is already defined", name];
  SparkModuleCommands()[name] = [handler copy];
}

static BOOL SparkPrivate(int fd, mode_t type, mode_t mode) {
  struct stat info;
  return fstat(fd, &info) == 0 && (info.st_mode & S_IFMT) == type && info.st_uid == getuid() && (info.st_mode & 0777) == mode;
}
static NSData *SparkConsumeToken(void) {
  int fd = openat(directoryFD, "token", O_RDONLY | O_NOFOLLOW | O_CLOEXEC);
  if (fd < 0) return nil;
  struct stat info;
  NSMutableData *data = nil;
  if (SparkPrivate(fd, S_IFREG, 0600) && fstat(fd, &info) == 0 && info.st_size >= 32 && info.st_size <= 256) {
    data = [NSMutableData dataWithLength:(NSUInteger)info.st_size];
    if (read(fd, data.mutableBytes, data.length) != (ssize_t)data.length) data = nil;
  }
  close(fd);
  // One-time: nothing else can read the token after launch.
  return data && unlinkat(directoryFD, "token", 0) == 0 ? data : nil;
}
static int SparkListen(NSString *path) {
  struct sockaddr_un address = {};
  address.sun_family = AF_UNIX;
  if (strlcpy(address.sun_path, path.fileSystemRepresentation, sizeof address.sun_path) >= sizeof address.sun_path) return -1;
  int fd = socket(AF_UNIX, SOCK_STREAM, 0);
  if (fd < 0) return -1;
  // Nothing can connect before listen(), so tightening the mode after bind() is race-free.
  if (fcntl(fd, F_SETFD, FD_CLOEXEC) != 0 || bind(fd, (struct sockaddr *)&address, sizeof address) != 0 ||
      chmod(address.sun_path, 0600) != 0 || listen(fd, 1) != 0) { close(fd); return -1; }
  return fd;
}

static NSData *SparkReadLine(int fd, NSMutableData *buffer) {
  for (;;) {
    const char *bytes = (const char *)buffer.bytes;
    const char *newline = (const char *)memchr(bytes, '\n', buffer.length);
    if (newline) {
      NSUInteger length = (NSUInteger)(newline - bytes);
      NSData *line = [buffer subdataWithRange:NSMakeRange(0, length)];
      [buffer replaceBytesInRange:NSMakeRange(0, length + 1) withBytes:NULL length:0];
      return line;
    }
    if (buffer.length > SparkMaxMessage) return nil;
    char chunk[4096];
    ssize_t count = recv(fd, chunk, sizeof chunk, 0);
    if (count < 0 && errno == EINTR) continue;
    if (count <= 0) return nil; // EOF, error, or the authentication timeout.
    [buffer appendBytes:chunk length:(NSUInteger)count];
  }
}
static BOOL SparkSend(int fd, NSDictionary *message) {
  NSMutableData *data = [[NSJSONSerialization dataWithJSONObject:message options:0 error:nil] mutableCopy];
  [data appendBytes:"\n" length:1];
  const char *bytes = (const char *)data.bytes;
  size_t remaining = data.length;
  while (remaining) {
    ssize_t count = send(fd, bytes, remaining, 0);
    if (count < 0 && errno == EINTR) continue;
    if (count <= 0) return NO;
    bytes += count; remaining -= (size_t)count;
  }
  return YES;
}
static NSDictionary *SparkFailure(NSString *code, NSString *message) {
  return @{ @"ok": @NO, @"error": @{ @"code": code, @"message": message } };
}

static void SparkWaitUntil(NSTimeInterval timeout, BOOL (^ready)(void), void (^done)(BOOL ready)) {
  if (ready()) { done(YES); return; }
  NSDate *deadline = [NSDate dateWithTimeIntervalSinceNow:timeout];
  NSTimer *timer = [NSTimer timerWithTimeInterval:0.02 repeats:YES block:^(NSTimer *timer) {
    BOOL now = ready();
    if (!now && deadline.timeIntervalSinceNow > 0) return;
    [timer invalidate]; done(now);
  }];
  [NSRunLoop.mainRunLoop addTimer:timer forMode:NSRunLoopCommonModes];
}
static BOOL SparkSettled(void) { return CACurrentMediaTime() - lastMount >= SparkSettleInterval; }
static NSTimeInterval SparkTimeout(id value, NSTimeInterval fallback) {
  return [value isKindOfClass:NSNumber.class] ? MIN(MAX([value doubleValue], 0), 120000) / 1000 : fallback;
}
static NSView *SparkFrameView(NSWindow *window) { return window.contentView.superview ?: window.contentView; }
static NSView *SparkFindTestID(NSView *view, NSString *testID) {
  if (view.isHidden) return nil;
  if ([view.accessibilityIdentifier isEqualToString:testID]) return view;
  for (NSView *child in view.subviews) {
    NSView *match = SparkFindTestID(child, testID);
    if (match) return match;
  }
  return nil;
}
static NSWindow *SparkResolveWindow(id target, NSString **failure) {
  if (![target isKindOfClass:NSString.class]) { *failure = @"Expected window: main, key, id:<identifier> or title:<title>"; return nil; }
  if ([target isEqual:@"key"]) {
    if (!NSApp.keyWindow) *failure = @"No key window. Driver-mode apps never activate; use main, id:<identifier> or title:<title>";
    return NSApp.keyWindow;
  }
  NSString *identifier = [target isEqual:@"main"] ? @"spark.main" : [target hasPrefix:@"id:"] ? [target substringFromIndex:3] : nil;
  NSString *title = [target hasPrefix:@"title:"] ? [target substringFromIndex:6] : nil;
  if (!identifier && !title) { *failure = @"Expected window: main, key, id:<identifier> or title:<title>"; return nil; }
  NSMutableArray<NSWindow *> *matches = [NSMutableArray new];
  for (NSWindow *window in NSApp.windows)
    if (identifier ? [window.identifier isEqualToString:identifier] : [window.title isEqualToString:title]) [matches addObject:window];
  if (matches.count != 1) { *failure = [NSString stringWithFormat:@"%lu windows match %@", (unsigned long)matches.count, target]; return nil; }
  return matches.firstObject;
}
static BOOL SparkCaptureName(id name) {
  if (![name isKindOfClass:NSString.class] || [name length] < 1 || [name length] > 100) return NO;
  NSCharacterSet *allowed = [NSCharacterSet characterSetWithCharactersInString:@"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-"];
  return [name rangeOfCharacterFromSet:allowed.invertedSet].location == NSNotFound && [name characterAtIndex:0] != '-';
}
// AppKit relies on the window server to tint a black selection layer. For offscreen captures
// use the system selection color on the filtered layer only, leaving cells untouched.
static void SparkCoverFilteredLayer(CALayer *layer, NSAppearance *appearance, NSMutableArray<dispatch_block_t> *restore) {
  if (layer.hidden) return;
  if (!layer.compositingFilter) {
    for (CALayer *sublayer in [layer.sublayers copy]) SparkCoverFilteredLayer(sublayer, appearance, restore);
    return;
  }
  CALayer *cover = [CALayer layer];
  cover.frame = layer.frame; cover.cornerRadius = layer.cornerRadius; cover.cornerCurve = layer.cornerCurve; cover.maskedCorners = layer.maskedCorners;
  [appearance performAsCurrentDrawingAppearance:^{ cover.backgroundColor = NSColor.unemphasizedSelectedContentBackgroundColor.CGColor; }];
  [layer.superlayer insertSublayer:cover above:layer];
  layer.hidden = YES;
  [restore addObject:^{ layer.hidden = NO; [cover removeFromSuperlayer]; }];
}
static void SparkPrepareCapture(NSView *view, NSMutableArray<dispatch_block_t> *restore) {
  if (view.isHidden) return;
  // Hidden windows get no reliable display-link tick. Let the masked-view patch render the current mask after layout.
  static Class maskedView = NSClassFromString(@"RNCMaskedView");
  static SEL refresh = NSSelectorFromString(@"updateMask");
  if ([view isKindOfClass:maskedView] && [view respondsToSelector:refresh]) ((void (*)(id, SEL))objc_msgSend)(view, refresh);
  NSTableRowView *row = [view isKindOfClass:NSTableRowView.class] ? (NSTableRowView *)view : nil;
  if (row.selected && !row.emphasized) {
    NSMutableSet<NSView *> *cells = [NSMutableSet new];
    for (NSInteger column = 0; column < row.numberOfColumns; column++) if ([row viewAtColumn:column]) [cells addObject:[row viewAtColumn:column]];
    for (NSView *child in row.subviews) {
      if ([cells containsObject:child] || child.isHidden || !child.layer) continue;
      [child.layer displayIfNeeded]; // AppKit adds the material layer when the view's layer first displays.
      SparkCoverFilteredLayer(child.layer, row.effectiveAppearance, restore);
    }
  }
  for (NSView *child in view.subviews) SparkPrepareCapture(child, restore);
}
// cacheDisplayInRect: draws the view tree, so it works for windows never shown on
// screen. CALayer rendering does not (docs/test-driver.md has the measurements).
static NSBitmapImageRep *SparkRender(NSView *view) {
  // Render at the scale of the approved images even on a 1x CI display.
  NSSize size = view.bounds.size;
  NSBitmapImageRep *rep = [[NSBitmapImageRep alloc] initWithBitmapDataPlanes:NULL
      pixelsWide:lround(size.width * 2) pixelsHigh:lround(size.height * 2)
      bitsPerSample:8 samplesPerPixel:4 hasAlpha:YES isPlanar:NO colorSpaceName:NSCalibratedRGBColorSpace
      bytesPerRow:0 bitsPerPixel:0];
  rep = [rep bitmapImageRepByRetaggingWithColorSpace:NSColorSpace.sRGBColorSpace];
  if (!rep) return nil;
  rep.size = size;
  NSMutableArray<dispatch_block_t> *restore = [NSMutableArray new];
  [CATransaction begin];
  [CATransaction setDisableActions:YES];
  @try {
    SparkPrepareCapture(view, restore);
    [view cacheDisplayInRect:view.bounds toBitmapImageRep:rep];
  } @finally {
    for (dispatch_block_t undo in restore) undo();
    [CATransaction commit];
  }
  return rep;
}
// Captures are created only inside the runner's private run directory.
static int SparkWriteCapture(NSString *file, NSData *data) {
  int fd = openat(directoryFD, file.fileSystemRepresentation, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW | O_CLOEXEC, 0600);
  if (fd < 0) return errno;
  const char *bytes = (const char *)data.bytes;
  size_t remaining = data.length;
  int failure = 0;
  while (remaining && !failure) {
    ssize_t count = write(fd, bytes, remaining);
    if (count < 0 && errno == EINTR) continue;
    if (count < 0) failure = errno;
    else { bytes += count; remaining -= (size_t)count; }
  }
  if (close(fd) != 0 && !failure) failure = errno;
  if (failure) unlinkat(directoryFD, file.fileSystemRepresentation, 0);
  return failure;
}

static void SparkCapture(NSDictionary *request, SparkDriverReply reply) {
  NSString *failure = nil;
  NSWindow *window = SparkResolveWindow(request[@"window"], &failure);
  if (!window) { reply(SparkFailure(@"E_NO_WINDOW", failure)); return; }
  NSString *name = request[@"name"];
  if (!SparkCaptureName(name)) { reply(SparkFailure(@"E_INVALID_ARGUMENT", @"Capture names use 1-100 of [A-Za-z0-9_-] and do not start with -")); return; }
  SparkWaitUntil(SparkTimeout(request[@"timeoutMs"], 5), ^{ return SparkSettled(); }, ^(BOOL settled) {
    if (!settled) { reply(SparkFailure(@"E_NOT_SETTLED", @"The UI kept mounting changes until the timeout")); return; }
    NSView *view = SparkFrameView(window);
    [window layoutIfNeeded];
    [view displayIfNeeded];
    NSBitmapImageRep *rep = SparkRender(view);
    NSData *png = [rep representationUsingType:NSBitmapImageFileTypePNG properties:@{}];
    if (!png) { reply(SparkFailure(@"E_RENDER", @"Rendering produced no image")); return; }
    NSString *file = [name stringByAppendingPathExtension:@"png"];
    int error = SparkWriteCapture(file, png);
    if (error) { reply(SparkFailure(@"E_IO", [NSString stringWithFormat:@"%@: %s", file, strerror(error)])); return; }
    reply(@{ @"ok": @YES, @"file": file, @"width": @(rep.pixelsWide), @"height": @(rep.pixelsHigh), @"scale": @2 });
  });
}
static void SparkSetAppearance(NSDictionary *request, SparkDriverReply reply) {
  NSString *value = request[@"appearance"];
  NSAppearanceName name = [value isEqual:@"dark"] ? NSAppearanceNameDarkAqua : [value isEqual:@"light"] ? NSAppearanceNameAqua : nil;
  if (!name) { reply(SparkFailure(@"E_INVALID_ARGUMENT", @"Appearance is light or dark")); return; }
  NSTimeInterval timeout = SparkTimeout(request[@"timeoutMs"], 10);
  // An override set while the app is still launching did not last (its first render came out in the OS
  // appearance), so it is applied once the first rendered UI has settled, as navigate waits too.
  SparkWaitUntil(timeout, ^{ return (BOOL)(lastMount > 0 && SparkSettled()); }, ^(BOOL launched) {
    if (!launched) { reply(SparkFailure(@"E_TIMEOUT", @"The app has not rendered")); return; }
    NSArray *names = @[NSAppearanceNameAqua, NSAppearanceNameDarkAqua];
    BOOL changed = ![[NSApp.effectiveAppearance bestMatchFromAppearancesWithNames:names] isEqualToString:name];
    // The app-level override, independent of the OS setting; per-window overrides still win.
    NSApp.appearance = [NSAppearance appearanceNamed:name];
    if (!changed) { reply(@{ @"ok": @YES, @"changed": @NO }); return; }
    CFTimeInterval changedAt = CACurrentMediaTime();
    SparkWaitUntil(timeout, ^{ return (BOOL)(lastMount > changedAt && SparkSettled()); }, ^(BOOL rendered) {
      reply(rendered ? @{ @"ok": @YES, @"changed": @YES } : SparkFailure(@"E_TIMEOUT", @"No UI update followed the appearance change"));
    });
  });
}
// Deep links and files arrive through application:openURLs:, the path the OS uses for a
// clicked link or a file opened from Finder, once the first render has settled so the
// app's link and open-file listeners are subscribed.
static void SparkOpenURL(NSURL *url, NSDictionary *request, SparkDriverReply reply) {
  id<NSApplicationDelegate> delegate = NSApp.delegate;
  if (![delegate respondsToSelector:@selector(application:openURLs:)]) { reply(SparkFailure(@"E_UNSUPPORTED", @"The application delegate does not open URLs")); return; }
  SparkWaitUntil(SparkTimeout(request[@"timeoutMs"], 30), ^{ return (BOOL)(lastMount > 0 && SparkSettled()); }, ^(BOOL rendered) {
    if (!rendered) { reply(SparkFailure(@"E_TIMEOUT", @"The app has not rendered")); return; }
    [delegate application:NSApp openURLs:@[url]];
    reply(@{ @"ok": @YES });
  });
}
static void SparkRestorePointer(void) {
  for (dispatch_block_t restore in pointerRestores.reverseObjectEnumerator) restore();
  pointerRestores = nil;
}
static void SparkPreparePointer(NSWindow *window, NSNumber *x, NSNumber *y, SparkDriverReply reply) {
  if (!pointerRestores) {
    pointerRestores = [NSMutableArray new];
    NSApplicationActivationPolicy policy = NSApp.activationPolicy;
    NSRunningApplication *previous = NSWorkspace.sharedWorkspace.frontmostApplication;
    [pointerRestores addObject:[^{
      [NSApp setActivationPolicy:policy];
      if (previous.processIdentifier != getpid()) [previous activateWithOptions:0];
    } copy]];
    if (policy == NSApplicationActivationPolicyProhibited) [NSApp setActivationPolicy:NSApplicationActivationPolicyRegular];
  }
  // Pointer input opts into foreground clicks; ordinary driver windows stay hidden.
  if (!window.isVisible) {
    NSWindowAnimationBehavior animation = window.animationBehavior;
    [pointerRestores addObject:[^{ [window orderOut:nil]; window.animationBehavior = animation; } copy]];
    window.animationBehavior = NSWindowAnimationBehaviorNone;
  }
  [window makeKeyAndOrderFront:nil];
  if (!NSApp.isActive) [NSApp activateIgnoringOtherApps:YES];
  [window layoutIfNeeded];
  NSView *root = SparkFrameView(window);
  if ([x doubleValue] < 0 || [y doubleValue] < 0 || [x doubleValue] >= NSWidth(root.bounds) || [y doubleValue] >= NSHeight(root.bounds)) {
    reply(SparkFailure(@"E_INVALID_ARGUMENT", @"pointerEvents expects x,y inside the captured window frame (top-left points)")); return;
  }
  NSPoint local = NSMakePoint(NSMinX(root.bounds) + [x doubleValue], root.isFlipped ? NSMinY(root.bounds) + [y doubleValue] : NSMaxY(root.bounds) - [y doubleValue]);
  NSPoint windowPoint = [root convertPoint:local toView:nil];
  NSMutableArray<NSString *> *events = [NSMutableArray new];
  NSTimeInterval now = NSProcessInfo.processInfo.systemUptime;
  NSInteger eventNumber = ++pointerEventNumber;
  for (NSUInteger i = 0; i < 2; i++) {
    NSEvent *event = [NSEvent mouseEventWithType:i == 0 ? NSEventTypeLeftMouseDown : NSEventTypeLeftMouseUp location:windowPoint modifierFlags:0 timestamp:now + i * 0.05 windowNumber:window.windowNumber context:nil eventNumber:eventNumber clickCount:1 pressure:i == 0 ? 1 : 0];
    NSData *data = event.CGEvent ? CFBridgingRelease(CGEventCreateData(NULL, event.CGEvent)) : nil;
    if (!data) { reply(SparkFailure(@"E_EVENT", @"Could not encode mouse events for the target window")); return; }
    [events addObject:[data base64EncodedStringWithOptions:0]];
  }
  reply(@{ @"ok": @YES, @"pid": @(getpid()), @"down": events[0], @"up": events[1] });
}
static void SparkPointerEvents(NSDictionary *request, SparkDriverReply reply) {
  NSString *failure = nil;
  NSWindow *window = SparkResolveWindow(request[@"window"], &failure);
  if (!window) { reply(SparkFailure(@"E_NO_WINDOW", failure)); return; }
  id x = request[@"x"], y = request[@"y"];
  if (![x isKindOfClass:NSNumber.class] || ![y isKindOfClass:NSNumber.class] ||
      !isfinite([x doubleValue]) || !isfinite([y doubleValue])) {
    reply(SparkFailure(@"E_INVALID_ARGUMENT", @"pointerEvents expects finite x,y")); return;
  }
  // Gesture recognizers attach after their views mount; do not click mid-mount. A zero timeout skips the wait.
  NSTimeInterval timeout = SparkTimeout(request[@"timeoutMs"], 5);
  SparkWaitUntil(timeout, ^{ return (BOOL)(timeout == 0 || SparkSettled()); }, ^(BOOL settled) {
    if (!settled) { reply(SparkFailure(@"E_NOT_SETTLED", @"The UI kept mounting changes until the timeout")); return; }
    SparkPreparePointer(window, x, y, reply);
  });
}
#pragma mark - Process-scoped interaction (the runner's native backend)

// Element snapshots, clicks, scrolls, keys and menus for the runner's `native` backend. Everything stays inside this
// process: no CGEvent posting, no Accessibility client, no permission, no activation and no key window. Element frames
// are screen points from the top-left of the primary screen. Menus are never tracked on screen (tracking would take the
// keyboard from the person using the Mac): opening one calls its delegate's menuNeedsUpdate: and menuWillOpen: and
// posts NSMenuDidBeginTrackingNotification, as AppKit's tracking does; menu elements get synthetic frames.
@protocol SparkAttributedText
- (NSAttributedString *)attributedText;
@end
static NSMutableArray<NSMenu *> *openMenus;

static CGFloat SparkScreenTop(void) { NSScreen *primary = NSScreen.screens.firstObject; return primary ? NSMaxY(primary.frame) : 0; }
static NSDictionary *SparkRectJSON(NSRect rect) {
  return @{ @"x": @(rect.origin.x), @"y": @(rect.origin.y), @"width": @(rect.size.width), @"height": @(rect.size.height) };
}
static NSRect SparkTopLeft(NSRect screen) { screen.origin.y = SparkScreenTop() - NSMaxY(screen); return screen; }

// Windows on screen front to back, then the app's hidden identified windows (a driven main window is never shown).
static NSArray<NSWindow *> *SparkInteractionWindows(void) {
  NSMutableArray<NSWindow *> *windows = [NSMutableArray new];
  for (NSWindow *window in NSApp.orderedWindows) if (window.contentView) [windows addObject:window];
  // AppKit omits attached sheets from orderedWindows, even while their controls accept clicks.
  for (NSWindow *window in NSApp.windows)
    if ((window.sheetParent || (!window.isVisible && window.identifier.length)) && window.contentView && ![windows containsObject:window]) [windows addObject:window];
  return windows;
}
static NSString *SparkWindowKey(NSWindow *window, NSArray<NSWindow *> *windows) {
  NSString *identifier = window.identifier;
  NSUInteger same = 0;
  for (NSWindow *other in windows) if (identifier.length && [other.identifier isEqualToString:identifier]) same++;
  return same == 1 ? identifier : [NSString stringWithFormat:@"window:%p", (__bridge void *)window];
}
static NSWindow *SparkInteractionWindow(id key, NSString **failure) {
  NSArray<NSWindow *> *windows = SparkInteractionWindows();
  if ([key isKindOfClass:NSString.class])
    for (NSWindow *window in windows) if ([SparkWindowKey(window, windows) isEqualToString:key]) return window;
  *failure = [NSString stringWithFormat:@"No window %@", key];
  return nil;
}
// A screen point (top-left origin, y down) as a point in the window's base coordinates, inside its frame view.
static BOOL SparkWindowPoint(NSWindow *window, NSDictionary *request, NSPoint *point) {
  id x = request[@"x"], y = request[@"y"];
  if (![x isKindOfClass:NSNumber.class] || ![y isKindOfClass:NSNumber.class] || !isfinite([x doubleValue]) || !isfinite([y doubleValue])) return NO;
  *point = [window convertPointFromScreen:NSMakePoint([x doubleValue], SparkScreenTop() - [y doubleValue])];
  NSView *root = SparkFrameView(window);
  return NSPointInRect([root convertPoint:*point fromView:nil], root.bounds);
}

static NSString *SparkRoleName(NSString *role) {
  if (![role isKindOfClass:NSString.class] || [role isEqual:NSAccessibilityGroupRole] || [role isEqual:NSAccessibilityUnknownRole]) return nil;
  NSString *name = [role hasPrefix:@"AX"] ? [role substringFromIndex:2] : role;
  return name.length ? [[name substringToIndex:1].lowercaseString stringByAppendingString:[name substringFromIndex:1]] : nil;
}
static NSString *SparkViewText(NSView *view) {
  if ([view isKindOfClass:NSTextField.class]) return ((NSTextField *)view).stringValue;
  if ([view isKindOfClass:NSTextView.class]) return ((NSTextView *)view).string;
  if ([view isKindOfClass:NSButton.class]) return ((NSButton *)view).title.length ? ((NSButton *)view).title : nil;
  if ([view respondsToSelector:@selector(attributedText)]) {
    id text = [(id<SparkAttributedText>)view attributedText];
    if ([text isKindOfClass:NSAttributedString.class]) return [text string];
  }
  return nil;
}
// Views with an identifier (testID), a role other than group, a label or text, each under its nearest listed ancestor.
// Hidden and fully transparent subtrees are skipped. A descendant does not repeat its ancestor's identifier (the NSButton
// inside a Spark Button carries the Button's testID) or text (the text view inside a selectable React Native paragraph),
// so one testID or text is one element.
static void SparkCollectViews(NSView *view, NSString *window, NSString *parent, NSString *ancestorID, NSString *ancestorText, NSMutableArray *out) {
  if (view.isHidden || view.alphaValue <= 0.01) return;
  NSString *identifier = view.accessibilityIdentifier.length ? view.accessibilityIdentifier : nil;
  if (identifier && [identifier isEqualToString:ancestorID]) identifier = nil;
  // A cell-based control (NSButton, NSTextField) is accessible through its cell.
  NSString *axRole = view.accessibilityRole;
  if ((!axRole || [axRole isEqual:NSAccessibilityUnknownRole]) && [view isKindOfClass:NSControl.class]) axRole = ((NSControl *)view).cell.accessibilityRole;
  NSString *role = SparkRoleName(axRole), *label = view.accessibilityLabel.length ? view.accessibilityLabel : nil;
  NSString *text = SparkViewText(view);
  if (text && ancestorText && [text isEqualToString:ancestorText]) text = nil;
  NSString *key = parent;
  if (identifier || role || label || text.length) {
    key = [NSString stringWithFormat:@"view:%p", (__bridge void *)view];
    NSRect frame = SparkTopLeft([view.window convertRectToScreen:[view convertRect:view.bounds toView:nil]]);
    NSMutableDictionary *element = [@{ @"key": key, @"window": window, @"frame": SparkRectJSON(frame) } mutableCopy];
    if (parent) element[@"parent"] = parent;
    if (identifier) element[@"id"] = identifier;
    if (role) element[@"role"] = role;
    if (label) element[@"label"] = label;
    if (text) element[@"text"] = text;
    [out addObject:element];
  }
  for (NSView *child in view.subviews) SparkCollectViews(child, window, key, identifier ?: ancestorID, text.length ? text : ancestorText, out);
}

static NSString *SparkMenuTitle(NSMenuItem *item) { return item.title.length ? item.title : item.submenu.title ?: @""; }
static NSArray<NSString *> *SparkMenuPath(NSMenuItem *item) {
  NSMutableArray<NSString *> *path = [NSMutableArray new];
  for (NSMenuItem *at = item; at; at = at.parentItem) [path insertObject:SparkMenuTitle(at) atIndex:0];
  return path;
}
// What AppKit does before it shows a menu or matches its key equivalents: lazy population, then validation.
static void SparkPrepareMenu(NSMenu *menu) {
  id<NSMenuDelegate> delegate = menu.delegate;
  if ([delegate respondsToSelector:@selector(menuNeedsUpdate:)]) [delegate menuNeedsUpdate:menu];
  [menu update];
}
static NSString *SparkStateName(NSControlStateValue state) { return state == NSControlStateValueOn ? @"on" : state == NSControlStateValueMixed ? @"mixed" : @"off"; }
static NSDictionary *SparkMenuItemJSON(NSMenuItem *item) {
  return @{ @"title": SparkMenuTitle(item), @"path": SparkMenuPath(item), @"enabled": @(item.isEnabled), @"hidden": @(item.isHidden),
            @"alternate": @(item.isAlternate), @"state": SparkStateName(item.state), @"keyEquivalent": item.keyEquivalent ?: @"",
            @"modifiers": @(item.keyEquivalentModifierMask & NSEventModifierFlagDeviceIndependentFlagsMask), @"submenu": @(item.submenu != nil), @"image": @(item.image != nil) };
}
// A menu bar path of item titles. Primary items win over alternates of the same title; separators never match.
static NSMenuItem *SparkMenuItemAt(id path, NSDictionary **failure) {
  if (![path isKindOfClass:NSArray.class] || ![path count]) { *failure = SparkFailure(@"E_INVALID_ARGUMENT", @"Expected a menu path of item titles"); return nil; }
  NSMenu *menu = NSApp.mainMenu;
  NSMenuItem *item = nil;
  for (NSUInteger index = 0; index < [path count]; index++) {
    NSString *title = path[index], *where = index ? [[path subarrayWithRange:NSMakeRange(0, index)] componentsJoinedByString:@" > "] : @"the menu bar";
    if (![title isKindOfClass:NSString.class]) { *failure = SparkFailure(@"E_INVALID_ARGUMENT", @"Menu path entries are titles"); return nil; }
    if (!menu) { *failure = SparkFailure(@"E_NOT_FOUND", [NSString stringWithFormat:@"%@ has no submenu", where]); return nil; }
    SparkPrepareMenu(menu);
    NSMutableArray<NSMenuItem *> *primary = [NSMutableArray new], *alternates = [NSMutableArray new];
    NSMutableArray<NSString *> *titles = [NSMutableArray new];
    for (NSMenuItem *candidate in menu.itemArray) {
      if (candidate.isSeparatorItem) continue;
      [titles addObject:SparkMenuTitle(candidate)];
      if ([SparkMenuTitle(candidate) isEqualToString:title]) [(candidate.isAlternate ? alternates : primary) addObject:candidate];
    }
    NSArray<NSMenuItem *> *matches = primary.count ? primary : alternates;
    if (matches.count != 1) {
      *failure = SparkFailure(matches.count ? @"E_AMBIGUOUS" : @"E_NOT_FOUND", [NSString stringWithFormat:@"%@ in %@ %@ (items: %@)", title, where,
        matches.count ? [NSString stringWithFormat:@"matches %lu items", (unsigned long)matches.count] : @"matches nothing", [titles componentsJoinedByString:@", "]]);
      return nil;
    }
    item = matches.firstObject;
    menu = item.submenu;
  }
  return item;
}
static void SparkCloseMenus(void) {
  if (!openMenus.count) return;
  NSArray<NSMenu *> *menus = openMenus;
  openMenus = nil;
  for (NSMenu *menu in menus.reverseObjectEnumerator)
    if ([menu.delegate respondsToSelector:@selector(menuDidClose:)]) [menu.delegate menuDidClose:menu];
  [NSNotificationCenter.defaultCenter postNotificationName:NSMenuDidEndTrackingNotification object:NSApp.mainMenu];
}
// Opens the submenus from the menu bar down to `item`'s. Opening the same chain again changes nothing.
static void SparkOpenMenus(NSMenuItem *item) {
  NSMutableArray<NSMenu *> *chain = [NSMutableArray new];
  for (NSMenuItem *at = item; at; at = at.parentItem) [chain insertObject:at.submenu atIndex:0];
  if ([openMenus isEqualToArray:chain]) return;
  SparkCloseMenus();
  [NSNotificationCenter.defaultCenter postNotificationName:NSMenuDidBeginTrackingNotification object:NSApp.mainMenu];
  openMenus = [NSMutableArray new];
  for (NSMenu *menu in chain) {
    SparkPrepareMenu(menu);
    if ([menu.delegate respondsToSelector:@selector(menuWillOpen:)]) [menu.delegate menuWillOpen:menu];
    [openMenus addObject:menu];
  }
}
static NSArray *SparkVisibleItems(NSMenu *menu) {
  NSMutableArray *items = [NSMutableArray new];
  for (NSMenuItem *item in menu.itemArray) if (!item.isSeparatorItem && !item.isHidden && !item.isAlternate) [items addObject:item];
  return items;
}
// Menu bar items, and the items of open menus as a user sees them with no modifier held. Keys are index paths.
static void SparkCollectMenus(NSMutableArray *out) {
  NSArray<NSMenuItem *> *bar = SparkVisibleItems(NSApp.mainMenu);
  for (NSUInteger index = 0; index < bar.count; index++)
    [out addObject:@{ @"key": [NSString stringWithFormat:@"menu:%lu", (unsigned long)[NSApp.mainMenu indexOfItem:bar[index]]], @"window": @"menubar", @"role": @"menuBarItem",
                      @"label": SparkMenuTitle(bar[index]), @"text": SparkMenuTitle(bar[index]), @"path": SparkMenuPath(bar[index]),
                      @"frame": SparkRectJSON(NSMakeRect(index * 120, 0, 120, 24)) }];
  for (NSUInteger depth = 0; depth < openMenus.count; depth++) {
    NSArray<NSMenuItem *> *items = SparkVisibleItems(openMenus[depth]);
    for (NSUInteger index = 0; index < items.count; index++) {
      NSMutableArray<NSString *> *indexes = [NSMutableArray new];
      for (NSMenuItem *at = items[index]; at; at = at.parentItem) [indexes insertObject:@([at.menu indexOfItem:at]).stringValue atIndex:0];
      [out addObject:@{ @"key": [@"menu:" stringByAppendingString:[indexes componentsJoinedByString:@"."]], @"window": @"menu", @"role": @"menuItem",
                        @"label": SparkMenuTitle(items[index]), @"text": SparkMenuTitle(items[index]), @"path": SparkMenuPath(items[index]),
                        @"frame": SparkRectJSON(NSMakeRect(depth * 240, 24 + index * 22, 240, 22)) }];
    }
  }
}

static void SparkElements(SparkDriverReply reply) {
  NSArray<NSWindow *> *windows = SparkInteractionWindows();
  NSMutableArray *windowList = [NSMutableArray new], *elements = [NSMutableArray new];
  for (NSWindow *window in windows) {
    NSString *key = SparkWindowKey(window, windows);
    [windowList addObject:@{ @"id": key, @"title": window.title ?: @"", @"type": [window isKindOfClass:NSPanel.class] ? @"panel" : @"window",
                             @"key": @(window.isKeyWindow), @"main": @([window.identifier isEqual:@"spark.main"]), @"visible": @(window.isVisible),
                             @"frame": SparkRectJSON(SparkTopLeft(window.frame)) }];
    SparkCollectViews(SparkFrameView(window), key, nil, nil, nil, elements);
  }
  SparkCollectMenus(elements);
  reply(@{ @"ok": @YES, @"windows": windowList, @"elements": elements });
}

// A click through -[NSWindow sendEvent:], AppKit's own hit testing, gesture recognizers and control tracking. NSWindow
// drops mouse events for a window that is not on screen, so a hidden window is ordered in for the click at alpha 0,
// behind other windows, ignoring real mouse events, and ordered out again; the app never activates and nothing becomes
// key. An inactive window delivers a click only to a view that accepts first mouse, so a React Native view's
// acceptsFirstMouse is set for the click. The mouse-up is queued before the mouse-down, so a control's tracking loop
// receives it; otherwise it is sent after the mouse-down returns.
static void SparkPress(NSDictionary *request, SparkDriverReply reply) {
  NSString *failure = nil;
  NSWindow *window = SparkInteractionWindow(request[@"window"], &failure);
  if (!window) { reply(SparkFailure(@"E_NO_WINDOW", failure)); return; }
  NSPoint point;
  if (!SparkWindowPoint(window, request, &point)) { reply(SparkFailure(@"E_INVALID_ARGUMENT", @"press expects x,y inside the window")); return; }
  BOOL right = [request[@"button"] isEqual:@"right"];
  NSInteger clicks = [request[@"clickCount"] isKindOfClass:NSNumber.class] ? MIN(MAX([request[@"clickCount"] integerValue], 1), 3) : 1;
  NSEventModifierFlags modifiers = [request[@"modifiers"] unsignedIntegerValue] & NSEventModifierFlagDeviceIndependentFlagsMask;
  BOOL order = !window.isVisible, ignores = window.ignoresMouseEvents;
  CGFloat alpha = window.alphaValue;
  NSWindowAnimationBehavior animation = window.animationBehavior;
  if (order) {
    window.animationBehavior = NSWindowAnimationBehaviorNone;
    window.alphaValue = 0;
    window.ignoresMouseEvents = YES;
    [window orderBack:nil];
  }
  NSView *hit = [SparkFrameView(window) hitTest:point];
  SEL getter = @selector(acceptsFirstMouse), setter = @selector(setAcceptsFirstMouse:);
  BOOL settable = [hit respondsToSelector:getter] && [hit respondsToSelector:setter];
  BOOL accepted = settable && ((BOOL (*)(id, SEL))objc_msgSend)(hit, getter);
  if (settable && !accepted) ((void (*)(id, SEL, BOOL))objc_msgSend)(hit, setter, YES);
  for (NSInteger click = 1; click <= clicks; click++) {
    NSInteger number = ++pointerEventNumber;
    NSTimeInterval now = NSProcessInfo.processInfo.systemUptime;
    NSEvent *down = [NSEvent mouseEventWithType:right ? NSEventTypeRightMouseDown : NSEventTypeLeftMouseDown location:point modifierFlags:modifiers timestamp:now
      windowNumber:window.windowNumber context:nil eventNumber:number clickCount:click pressure:1];
    NSEvent *up = [NSEvent mouseEventWithType:right ? NSEventTypeRightMouseUp : NSEventTypeLeftMouseUp location:point modifierFlags:modifiers timestamp:now + 0.05
      windowNumber:window.windowNumber context:nil eventNumber:number clickCount:click pressure:0];
    [NSApp postEvent:up atStart:NO];
    [window sendEvent:down];
    NSEvent *pending = [NSApp nextEventMatchingMask:right ? NSEventMaskRightMouseUp : NSEventMaskLeftMouseUp untilDate:nil inMode:NSDefaultRunLoopMode dequeue:YES];
    if (pending.eventNumber == number) [window sendEvent:pending];
    else if (pending) [NSApp postEvent:pending atStart:YES];
  }
  if (settable && !accepted) ((void (*)(id, SEL, BOOL))objc_msgSend)(hit, setter, NO);
  if (order) {
    [window orderOut:nil];
    window.alphaValue = alpha;
    window.ignoresMouseEvents = ignores;
    window.animationBehavior = animation;
  }
  reply(@{ @"ok": @YES, @"view": hit ? NSStringFromClass(hit.class) : @"" });
}
// Scrolls an element listed by `elements` into view in its enclosing scroll views, as AppKit's scroll-to-visible
// accessibility action does, so a click can reach it. A key that no longer names a view in the window is not found.
static NSView *SparkViewWithKey(NSView *view, NSString *key) {
  if ([[NSString stringWithFormat:@"view:%p", (__bridge void *)view] isEqualToString:key]) return view;
  for (NSView *child in view.subviews) {
    NSView *found = SparkViewWithKey(child, key);
    if (found) return found;
  }
  return nil;
}
static void SparkReveal(NSDictionary *request, SparkDriverReply reply) {
  NSString *failure = nil;
  NSWindow *window = SparkInteractionWindow(request[@"window"], &failure);
  if (!window) { reply(SparkFailure(@"E_NO_WINDOW", failure)); return; }
  NSView *view = [request[@"key"] isKindOfClass:NSString.class] ? SparkViewWithKey(SparkFrameView(window), request[@"key"]) : nil;
  if (!view) { reply(SparkFailure(@"E_NOT_FOUND", [NSString stringWithFormat:@"No view %@ in the window", request[@"key"]])); return; }
  reply(@{ @"ok": @YES, @"scrolled": @([view scrollRectToVisible:view.bounds]) });
}
// A pixel-precise scroll wheel event sent to the view under the point, which passes it up to its scroll view.
static void SparkScroll(NSDictionary *request, SparkDriverReply reply) {
  NSString *failure = nil;
  NSWindow *window = SparkInteractionWindow(request[@"window"], &failure);
  if (!window) { reply(SparkFailure(@"E_NO_WINDOW", failure)); return; }
  NSPoint point;
  if (!SparkWindowPoint(window, request, &point)) { reply(SparkFailure(@"E_INVALID_ARGUMENT", @"scroll expects x,y inside the window")); return; }
  double dx = [request[@"dx"] doubleValue], dy = [request[@"dy"] doubleValue];
  if (!isfinite(dx) || !isfinite(dy) || fabs(dx) > 100000 || fabs(dy) > 100000) { reply(SparkFailure(@"E_INVALID_ARGUMENT", @"scroll expects finite dx,dy up to 100000 points")); return; }
  NSView *hit = [SparkFrameView(window) hitTest:point];
  CGEventRef wheel = CGEventCreateScrollWheelEvent(NULL, kCGScrollEventUnitPixel, 2, (int32_t)lround(dy), (int32_t)lround(dx));
  NSEvent *event = wheel ? [NSEvent eventWithCGEvent:wheel] : nil;
  if (wheel) CFRelease(wheel);
  if (!hit || !event) { reply(SparkFailure(@"E_EVENT", @"Could not deliver a scroll event at that point")); return; }
  [hit scrollWheel:event];
  reply(@{ @"ok": @YES, @"view": NSStringFromClass(hit.class) });
}

// US ANSI virtual key codes for the characters accelerators name.
static unsigned short SparkKeyCode(unichar key) {
  static const char *const ascii = "asdfhgzxcv\0bqweryt123465=97-80]ou[ip\0lj'k;\\,/nm.\0\0`";
  switch (key) {
    case '\r': return 36; case '\t': return 48; case ' ': return 49; case 0x7f: return 51; case 0x1b: return 53;
    case NSUpArrowFunctionKey: return 126; case NSDownArrowFunctionKey: return 125; case NSLeftArrowFunctionKey: return 123; case NSRightArrowFunctionKey: return 124;
    case NSDeleteFunctionKey: return 117; case NSHomeFunctionKey: return 115; case NSEndFunctionKey: return 119; case NSPageUpFunctionKey: return 116; case NSPageDownFunctionKey: return 121;
  }
  static const unsigned short function[] = { 122, 120, 99, 118, 96, 97, 98, 100, 101, 109, 103, 111, 105, 107, 113, 106, 64, 79, 80, 90 };
  if (key >= NSF1FunctionKey && key <= NSF20FunctionKey) return function[key - NSF1FunctionKey];
  unichar lower = key < 128 ? (unichar)tolower(key) : key;
  for (unsigned short code = 0; code < 51; code++) if (ascii[code] && ascii[code] == lower) return code;
  return 0xffff;
}
// One key press. Command and Control chords go through the window's and then the main menu's key equivalents, as
// -[NSApplication sendEvent:] does; other keys go to the window's first responder. Escape closes open menus.
static void SparkKey(NSDictionary *request, SparkDriverReply reply) {
  NSString *key = request[@"key"];
  if (![key isKindOfClass:NSString.class] || key.length != 1) { reply(SparkFailure(@"E_INVALID_ARGUMENT", @"key expects one character")); return; }
  unichar character = [key characterAtIndex:0];
  unsigned short code = SparkKeyCode(character);
  if (code == 0xffff) { reply(SparkFailure(@"E_UNSUPPORTED", [NSString stringWithFormat:@"No key code for %@", key])); return; }
  NSEventModifierFlags modifiers = [request[@"modifiers"] unsignedIntegerValue] & NSEventModifierFlagDeviceIndependentFlagsMask;
  if (openMenus.count) {
    if (character != 0x1b || modifiers) { reply(SparkFailure(@"E_UNSUPPORTED", @"Only Escape is supported while a menu is open")); return; }
    SparkCloseMenus();
    reply(@{ @"ok": @YES, @"handledBy": @"menu" });
    return;
  }
  NSString *failure = nil;
  NSWindow *window = SparkInteractionWindow(request[@"window"] ?: @"spark.main", &failure);
  if (!window) { reply(SparkFailure(@"E_NO_WINDOW", failure)); return; }
  // AppKit spells Shift+letter in uppercase (RNNativeMenu.mm keeps key equivalents that way).
  NSString *characters = (modifiers & NSEventModifierFlagShift) && character < 128 && isalpha(character) ? key.uppercaseString : key;
  NSTimeInterval now = NSProcessInfo.processInfo.systemUptime;
  NSEvent *down = [NSEvent keyEventWithType:NSEventTypeKeyDown location:NSZeroPoint modifierFlags:modifiers timestamp:now windowNumber:window.windowNumber
    context:nil characters:characters charactersIgnoringModifiers:characters isARepeat:NO keyCode:code];
  NSEvent *up = [NSEvent keyEventWithType:NSEventTypeKeyUp location:NSZeroPoint modifierFlags:modifiers timestamp:now + 0.05 windowNumber:window.windowNumber
    context:nil characters:characters charactersIgnoringModifiers:characters isARepeat:NO keyCode:code];
  NSString *handledBy = nil;
  if (modifiers & (NSEventModifierFlagCommand | NSEventModifierFlagControl)) {
    if ([window performKeyEquivalent:down]) handledBy = @"window";
    else if ([NSApp.mainMenu performKeyEquivalent:down]) handledBy = @"menu";
  }
  if (!handledBy) {
    [window sendEvent:down];
    [window sendEvent:up];
    handledBy = @"responder";
  }
  reply(@{ @"ok": @YES, @"handledBy": handledBy });
}

static void SparkMenuCommand(NSString *command, NSDictionary *request, SparkDriverReply reply) {
  if ([command isEqual:@"menuClose"]) { BOOL open = openMenus.count > 0; SparkCloseMenus(); reply(@{ @"ok": @YES, @"closed": @(open) }); return; }
  if ([command isEqual:@"helpSearch"]) {
    NSString *query = request[@"query"];
    if (![query isKindOfClass:NSString.class] || !query.length) { reply(SparkFailure(@"E_INVALID_ARGUMENT", @"helpSearch expects a query")); return; }
    NSMenuItem *help = nil;
    for (NSMenuItem *item in NSApp.mainMenu.itemArray) if (NSApp.helpMenu && item.submenu == NSApp.helpMenu) help = item;
    if (!help) { reply(SparkFailure(@"E_NOT_FOUND", @"The menu bar has no Help menu (NSApp.helpMenu)")); return; }
    // Typing in Help search opens the Help menu, then lists every visible item whose title contains the query.
    SparkOpenMenus(help);
    NSMutableArray *results = [NSMutableArray new];
    NSMutableArray<NSMenu *> *pending = [NSMutableArray arrayWithObject:NSApp.mainMenu];
    while (pending.count) {
      NSMenu *menu = pending.firstObject;
      [pending removeObjectAtIndex:0];
      for (NSMenuItem *item in SparkVisibleItems(menu)) {
        if (item.submenu) { SparkPrepareMenu(item.submenu); [pending addObject:item.submenu]; }
        else if ([SparkMenuTitle(item) rangeOfString:query options:NSCaseInsensitiveSearch | NSDiacriticInsensitiveSearch].location != NSNotFound) [results addObject:SparkMenuPath(item)];
      }
    }
    reply(@{ @"ok": @YES, @"helpMenu": SparkMenuTitle(help), @"results": results });
    return;
  }
  NSDictionary *failure = nil;
  NSMenuItem *item = SparkMenuItemAt(request[@"path"], &failure);
  if (!item) { reply(failure); return; }
  if ([command isEqual:@"menuItem"]) {
    NSMutableArray *alternates = [NSMutableArray new];
    for (NSInteger index = [item.menu indexOfItem:item] + 1; index < item.menu.numberOfItems && [item.menu itemAtIndex:index].isAlternate; index++)
      [alternates addObject:SparkMenuItemJSON([item.menu itemAtIndex:index])];
    NSMutableDictionary *result = [SparkMenuItemJSON(item) mutableCopy];
    result[@"ok"] = @YES;
    result[@"alternates"] = alternates;
    reply(result);
  } else if ([command isEqual:@"menuOpen"]) {
    if (!item.submenu) { reply(SparkFailure(@"E_INVALID_ARGUMENT", [NSString stringWithFormat:@"%@ has no submenu", [SparkMenuPath(item) componentsJoinedByString:@" > "]])); return; }
    SparkOpenMenus(item);
    NSMutableArray *items = [NSMutableArray new];
    for (NSMenuItem *child in SparkVisibleItems(item.submenu)) [items addObject:SparkMenuItemJSON(child)];
    reply(@{ @"ok": @YES, @"items": items });
  } else {
    // Choosing an item: the menus close, then -[NSMenu performActionForItemAtIndex:] sends the action with
    // AppKit's will/did-send notifications, after validation.
    NSString *name = [SparkMenuPath(item) componentsJoinedByString:@" > "];
    if (item.submenu || item.isHidden) { reply(SparkFailure(@"E_INVALID_ARGUMENT", [NSString stringWithFormat:@"%@ is %@", name, item.submenu ? @"a submenu" : @"hidden"])); return; }
    if (!item.isEnabled) { reply(SparkFailure(@"E_DISABLED", [NSString stringWithFormat:@"%@ is disabled", name])); return; }
    SparkCloseMenus();
    [item.menu performActionForItemAtIndex:[item.menu indexOfItem:item]];
    reply(@{ @"ok": @YES });
  }
}
static void SparkSettle(NSDictionary *request, SparkDriverReply reply) {
  SparkWaitUntil(SparkTimeout(request[@"timeoutMs"], 5), ^{ return SparkSettled(); }, ^(BOOL settled) { reply(@{ @"ok": @YES, @"settled": @(settled) }); });
}
static void SparkExecute(NSDictionary *request, SparkDriverReply reply) {
  NSString *command = request[@"command"];
  if ([command isEqual:@"ping"]) reply(@{ @"ok": @YES });
  else if ([command isEqual:@"navigate"]) {
    NSURL *url = [request[@"url"] isKindOfClass:NSString.class] ? [NSURL URLWithString:request[@"url"]] : nil;
    if (!url.scheme.length || url.isFileURL) { reply(SparkFailure(@"E_INVALID_ARGUMENT", @"navigate expects a non-file URL; open files with openFile")); return; }
    SparkOpenURL(url, request, reply);
  }
  else if ([command isEqual:@"openFile"]) {
    NSString *path = request[@"path"];
    if (![path isKindOfClass:NSString.class] || !path.isAbsolutePath) { reply(SparkFailure(@"E_INVALID_ARGUMENT", @"openFile expects an absolute path")); return; }
    BOOL directory = NO;
    if (![NSFileManager.defaultManager fileExistsAtPath:path isDirectory:&directory]) { reply(SparkFailure(@"E_NOT_FOUND", [NSString stringWithFormat:@"No file at %@", path])); return; }
    SparkOpenURL([NSURL fileURLWithPath:path isDirectory:directory], request, reply);
  }
  else if ([command isEqual:@"waitFor"]) {
    NSString *testID = request[@"testID"];
    if (![testID isKindOfClass:NSString.class] || !testID.length) { reply(SparkFailure(@"E_INVALID_ARGUMENT", @"waitFor expects testID")); return; }
    __block NSView *match = nil;
    SparkWaitUntil(SparkTimeout(request[@"timeoutMs"], 10), ^{
      for (NSWindow *window in NSApp.windows) if ((match = SparkFindTestID(SparkFrameView(window), testID))) return YES;
      return NO;
    }, ^(BOOL found) {
      if (!found) { reply(SparkFailure(@"E_TIMEOUT", [NSString stringWithFormat:@"No view with testID %@", testID])); return; }
      // Points from the top-left of the frame view, the area `capture` renders, so frames map onto capture pixels.
      NSView *root = SparkFrameView(match.window);
      NSRect frame = [match convertRect:match.bounds toView:root];
      if (!root.isFlipped) frame.origin.y = NSHeight(root.bounds) - NSMaxY(frame);
      reply(@{ @"ok": @YES, @"window": match.window.identifier ?: @"", @"frame": @{ @"x": @(frame.origin.x), @"y": @(frame.origin.y), @"width": @(frame.size.width), @"height": @(frame.size.height) } });
    });
  }
  else if ([command isEqual:@"setAppAppearance"]) SparkSetAppearance(request, reply);
  else if ([command isEqual:@"capture"]) SparkCapture(request, reply);
  else if ([command isEqual:@"pointerEvents"]) SparkPointerEvents(request, reply);
  else if ([command isEqual:@"restorePointer"]) { SparkRestorePointer(); reply(@{ @"ok": @YES }); }
  else if ([command isEqual:@"elements"]) SparkElements(reply);
  else if ([command isEqual:@"settle"]) SparkSettle(request, reply);
  else if ([command isEqual:@"reveal"]) SparkReveal(request, reply);
  else if ([command isEqual:@"press"]) SparkPress(request, reply);
  else if ([command isEqual:@"scroll"]) SparkScroll(request, reply);
  else if ([command isEqual:@"key"]) SparkKey(request, reply);
  else if ([@[@"menuItem", @"menuOpen", @"menuClose", @"menuSelect", @"helpSearch"] containsObject:command]) SparkMenuCommand(command, request, reply);
  else if ([command isKindOfClass:NSString.class] && SparkModuleCommands()[command]) SparkModuleCommands()[command](request, reply);
  else reply(SparkFailure(@"E_UNKNOWN_COMMAND", [NSString stringWithFormat:@"Unknown command %@", command]));
}

static NSDictionary *SparkParse(NSData *line) {
  id value = line ? [NSJSONSerialization JSONObjectWithData:line options:0 error:nil] : nil;
  return [value isKindOfClass:NSDictionary.class] ? value : nil;
}
static void SparkSession(int fd) {
  NSMutableData *buffer = [NSMutableData new];
  struct timeval limit = { 10, 0 }, unlimited = { 0, 0 };
  setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &limit, sizeof limit);
  NSString *presented = SparkParse(SparkReadLine(fd, buffer))[@"token"];
  NSData *candidate = [presented isKindOfClass:NSString.class] ? [presented dataUsingEncoding:NSUTF8StringEncoding] : nil;
  if (candidate.length != token.length || timingsafe_bcmp(candidate.bytes, token.bytes, token.length) != 0) {
    NSLog(@"Spark test driver: authentication failed");
    SparkSend(fd, SparkFailure(@"E_AUTH", @"Authentication failed"));
    return;
  }
  setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &unlimited, sizeof unlimited);
  authenticated = true;
  if (!SparkSend(fd, @{ @"ok": @YES, @"protocol": @1 })) return;
  for (;;) {
    NSData *line = SparkReadLine(fd, buffer);
    if (!line) return;
    NSDictionary *request = SparkParse(line);
    id identifier = request[@"id"] ?: NSNull.null;
    if ([request[@"command"] isEqual:@"quit"]) { SparkSend(fd, @{ @"id": identifier, @"ok": @YES }); return; }
    __block NSDictionary *reply = nil;
    dispatch_semaphore_t done = dispatch_semaphore_create(0);
    if (!request) reply = SparkFailure(@"E_INVALID_ARGUMENT", @"Expected a JSON object");
    else dispatch_async(dispatch_get_main_queue(), ^{
      SparkExecute(request, ^(NSDictionary *result) { reply = result; dispatch_semaphore_signal(done); });
    });
    if (request) dispatch_semaphore_wait(done, DISPATCH_TIME_FOREVER);
    NSMutableDictionary *message = [reply mutableCopy];
    message[@"id"] = identifier;
    if (!SparkSend(fd, message)) return;
  }
}
// One session per launch. When it ends (quit, disconnect or failed
// authentication) the driver closes and the app quits: it belongs to the runner.
static void SparkServe(void) {
  int fd;
  do fd = accept(listenFD, NULL, NULL); while (fd < 0 && errno == EINTR);
  if (fd >= 0) {
    uid_t uid; gid_t gid;
    int one = 1, flags = fcntl(fd, F_GETFL);
    // Accepted sockets inherit the listener's flags; replies rely on blocking I/O.
    if (getpeereid(fd, &uid, &gid) == 0 && uid == getuid() && flags >= 0 && fcntl(fd, F_SETFL, flags & ~O_NONBLOCK) == 0 &&
        fcntl(fd, F_SETFD, FD_CLOEXEC) == 0 && setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &one, sizeof one) == 0)
      SparkSession(fd);
    else NSLog(@"Spark test driver: rejected a client");
    close(fd);
  }
  close(listenFD);
  unlink(socketPath.fileSystemRepresentation);
  dispatch_async(dispatch_get_main_queue(), ^{ SparkRestorePointer(); SparkDriverTerminate(); });
}

BOOL SparkTestDriverStart(void) {
  NSCAssert(NSThread.isMainThread, @"The test driver starts on the main thread");
  const char *directory = getenv("SPARK_TEST_DRIVER_DIR");
  if (!directory) return NO;
  NSString *path = @(directory);
  unsetenv("SPARK_TEST_DRIVER_DIR"); // Child processes never inherit driver mode. Invalidates `directory`.
  if (!path.isAbsolutePath) SparkDriverRefuse(@"SPARK_TEST_DRIVER_DIR must be absolute");
  directoryFD = open(path.fileSystemRepresentation, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
  if (directoryFD < 0 || !SparkPrivate(directoryFD, S_IFDIR, 0700)) SparkDriverRefuse(@"The run directory must be a 0700 directory owned by this user");
  token = SparkConsumeToken();
  if (!token) SparkDriverRefuse(@"The run directory needs a 0600 token file of 32-256 bytes");
  socketPath = [path stringByAppendingPathComponent:@"driver.sock"];
  listenFD = SparkListen(socketPath);
  if (listenFD < 0) SparkDriverRefuse([NSString stringWithFormat:@"Unable to listen on %@: %s", socketPath, strerror(errno)]);
  active = YES;
  // Never take focus from the person using this Mac, and avoid App Nap timer throttling.
  [NSApp setActivationPolicy:NSApplicationActivationPolicyProhibited];
  activity = [NSProcessInfo.processInfo beginActivityWithOptions:NSActivityUserInitiatedAllowingIdleSystemSleep reason:@"Spark test driver"];
  [NSThread detachNewThreadWithBlock:^{ SparkServe(); }];
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 30 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
    if (authenticated) return;
    NSLog(@"Spark test driver: no authenticated client within 30 seconds");
    SparkDriverTerminate();
  });
  return YES;
}
