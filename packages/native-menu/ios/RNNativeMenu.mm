#import "RNNativeMenu.h"
#import <React/RCTUtils.h>
#import <AppKit/AppKit.h>
#import <objc/runtime.h>

static char RoleKey, LocationKey;
static NSDictionary<NSString *, NSString *> *RoleSelectors(void) {
  return @{ @"new": @"newDocument:", @"open": @"openDocument:", @"save": @"saveDocument:", @"saveAs": @"saveDocumentAs:", @"clearRecentDocuments": @"clearRecentDocuments:",
    @"about": @"orderFrontStandardAboutPanel:", @"settings": @"showPreferencesWindow:", @"hide": @"hide:", @"hideOthers": @"hideOtherApplications:", @"showAll": @"unhideAllApplications:", @"quit": @"terminate:",
    @"undo": @"undo:", @"redo": @"redo:", @"cut": @"cut:", @"copy": @"copy:", @"paste": @"paste:", @"selectAll": @"selectAll:", @"minimize": @"performMiniaturize:", @"zoom": @"performZoom:", @"close": @"performClose:", @"toggleFullscreen": @"toggleFullScreen:" };
}
static NSString *Role(NSMenuItem *item) {
  NSString *role = objc_getAssociatedObject(item, &RoleKey);
  if (role) return role;
  if (item.submenu && item.submenu == NSApp.servicesMenu) return @"services";
  // React Native's macOS storyboard reserves Command-comma for Preferences,
  // but leaves its action unset until an application supplies a handler.
  if (!item.action && !item.submenu && [item.keyEquivalent isEqual:@","] &&
      item.keyEquivalentModifierMask == NSEventModifierFlagCommand) return @"settings";
  NSString *action = item.action ? NSStringFromSelector(item.action) : @"";
  if ([action isEqual:@"showSettingsWindow:"] || [action isEqual:@"showPreferences:"]) return @"settings";
  for (NSString *key in RoleSelectors()) if ([RoleSelectors()[key] isEqual:action]) return key;
  return nil;
}
static NSMenuItem *Find(NSMenu *menu, NSDictionary *target, BOOL recursive) {
  for (NSMenuItem *item in menu.itemArray) {
    if ((target[@"id"] && [item.identifier isEqual:target[@"id"]]) || (target[@"role"] && [Role(item) isEqual:target[@"role"]]) || (target[@"menu"] && [objc_getAssociatedObject(item, &LocationKey) isEqual:target[@"menu"]])) return item;
    if (recursive && item.submenu) { NSMenuItem *found = Find(item.submenu, target, YES); if (found) return found; }
  }
  return nil;
}
static void Fail(NSString *code, NSString *message) { @throw [NSException exceptionWithName:code reason:message userInfo:nil]; }
// AppKit treats an uppercase key equivalent as Shift plus the lowercase key.
static NSString *KeyIdentity(NSString *key, NSEventModifierFlags modifiers) {
  if (![key.lowercaseString isEqual:key]) modifiers |= NSEventModifierFlagShift;
  return [NSString stringWithFormat:@"%lu:%@", (unsigned long)(modifiers & NSEventModifierFlagDeviceIndependentFlagsMask), key.lowercaseString];
}
static NSMenuItem *KeyHolder(NSMenu *menu, NSString *identity, NSMenuItem *except) {
  for (NSMenuItem *item in menu.itemArray) {
    if (item != except && item.keyEquivalent.length && [KeyIdentity(item.keyEquivalent, item.keyEquivalentModifierMask) isEqual:identity]) return item;
    NSMenuItem *found = item.submenu ? KeyHolder(item.submenu, identity, except) : nil;
    if (found) return found;
  }
  return nil;
}

// Wraps a submenu's existing delegate: every NSMenuDelegate call (menuNeedsUpdate:, lazy
// population, highlighting) still reaches it, and menuWillOpen:/menuDidClose: also report
// lifecycle. Delegate callbacks fire per submenu; NSMenu tracking notifications fire once per
// tracking session, so they cannot identify which submenu opened.
@interface SparkMenuLifecycleDelegate : NSObject <NSMenuDelegate>
@property (weak) id<NSMenuDelegate> original;
@property (copy) void (^lifecycle)(NSMenu *, NSString *);
@end
@implementation SparkMenuLifecycleDelegate
- (BOOL)respondsToSelector:(SEL)selector { return [super respondsToSelector:selector] || [self.original respondsToSelector:selector]; }
- (id)forwardingTargetForSelector:(SEL)selector { return [self.original respondsToSelector:selector] ? self.original : [super forwardingTargetForSelector:selector]; }
- (void)menuWillOpen:(NSMenu *)menu {
  if ([self.original respondsToSelector:_cmd]) [self.original menuWillOpen:menu];
  if (menu.delegate == self) self.lifecycle(menu, @"open");
}
- (void)menuDidClose:(NSMenu *)menu {
  if ([self.original respondsToSelector:_cmd]) [self.original menuDidClose:menu];
  if (menu.delegate == self) self.lifecycle(menu, @"close");
}
@end

@interface RNNativeMenu ()
@property NSMutableArray<void (^)(void)> *undo;
@property NSArray *published;
@property BOOL observing;
@property NSHashTable<NSMenuItem *> *configured;
@property NSHashTable<NSMenuItem *> *created;
@property NSSet<NSMenuItem *> *retainedRoots;
- (void)restore;
@end
@implementation RNNativeMenu
RCT_EXPORT_MODULE(NativeMenu)
+ (BOOL)requiresMainQueueSetup { return YES; }
- (instancetype)init { if (self = [super init]) { _undo = [NSMutableArray new]; _published = @[]; _configured = [NSHashTable weakObjectsHashTable]; _created = [NSHashTable weakObjectsHashTable]; } return self; }
- (NSArray<NSString *> *)supportedEvents { return @[@"NativeMenuAction", @"NativeMenuLifecycle"]; }
- (void)startObserving { self.observing = YES; }
- (void)stopObserving { self.observing = NO; }
- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:(const facebook::react::ObjCTurboModule::InitParams &)params { return std::make_shared<facebook::react::NativeMenuSpecJSI>(params); }
- (void)restore { for (void (^undo)(void) in self.undo.reverseObjectEnumerator) undo(); [self.undo removeAllObjects]; [self.configured removeAllObjects]; [self.created removeAllObjects]; }
- (NSSet<NSMenuItem *> *)retainableRoots:(NSArray *)configs {
  if (configs.count != self.published.count) return nil;
  NSArray *keys = @[@"id", @"target", @"placement"];
  NSMutableSet *roots = [NSMutableSet new];
  for (NSUInteger i = 0; i < configs.count; i++) {
    NSDictionary *previous = self.published[i], *next = configs[i];
    if (![next isKindOfClass:NSDictionary.class]) return nil;
    if (![[previous dictionaryWithValuesForKeys:keys] isEqual:[next dictionaryWithValuesForKeys:keys]]) return nil;
    if (!next[@"id"]) continue;
    NSMenuItem *item = Find(NSApp.mainMenu, @{ @"id": next[@"id"] }, NO);
    if (!item || ![self.created containsObject:item]) continue;
    if (!previous[@"items"] || !next[@"items"]) return nil;
    NSMutableDictionary *before = previous.mutableCopy, *after = next.mutableCopy;
    [before removeObjectForKey:@"items"]; [after removeObjectForKey:@"items"];
    // Reinstall all custom roots if one needs replacement so placement runs in order.
    if (![before isEqual:after]) return nil;
    [roots addObject:item];
  }
  return roots;
}
- (void)identifyNativeMenus {
  NSMenu *main = NSApp.mainMenu;
  for (NSMenuItem *item in main.itemArray) {
    if (objc_getAssociatedObject(item, &LocationKey)) continue;
    NSString *location = nil;
    if (item == main.itemArray.firstObject) location = @"app";
    else if (item.submenu == NSApp.windowsMenu) location = @"window";
    else if (item.submenu == NSApp.helpMenu) location = @"help";
    else if (Find(item.submenu, @{ @"role": @"copy" }, YES) || Find(item.submenu, @{ @"role": @"undo" }, YES)) location = @"edit";
    else if (Find(item.submenu, @{ @"role": @"open" }, YES) || Find(item.submenu, @{ @"role": @"close" }, YES)) location = @"file";
    else if (Find(item.submenu, @{ @"role": @"toggleFullscreen" }, YES)) location = @"view";
    if (location) objc_setAssociatedObject(item, &LocationKey, location, OBJC_ASSOCIATION_COPY_NONATOMIC);
  }
}
- (NSInteger)index:(NSDictionary *)placement inMenu:(NSMenu *)menu {
  if (!placement) return menu.numberOfItems;
  NSDictionary *target = placement[@"before"] ?: placement[@"after"];
  NSMenuItem *item = Find(menu, target, NO);
  if (!item) Fail(@"E_NOT_FOUND", @"Menu placement target was not found");
  return [menu indexOfItem:item] + (placement[@"after"] ? 1 : 0);
}
- (void)save:(NSMenuItem *)item {
  NSMenu *menu = item.menu; NSInteger index = [menu indexOfItem:item];
  NSString *title = item.title, *key = item.keyEquivalent, *identifier = item.identifier;
  id target = item.target, represented = item.representedObject, role = objc_getAssociatedObject(item, &RoleKey);
  SEL action = item.action; BOOL enabled = item.enabled, hidden = item.hidden, alternate = item.alternate;
  NSControlStateValue state = item.state; NSEventModifierFlags modifiers = item.keyEquivalentModifierMask;
  NSImage *image = item.image;
#if __MAC_OS_X_VERSION_MAX_ALLOWED >= 270000
  NSInteger imageVisibility = 0;
  if (@available(macOS 27.0, *)) imageVisibility = item.preferredImageVisibility;
#endif
  [self.undo addObject:^{
    item.title = title; item.keyEquivalent = key; item.identifier = identifier; item.target = target; item.action = action;
    item.representedObject = represented; item.enabled = enabled; item.hidden = hidden; item.state = state; item.alternate = alternate; item.keyEquivalentModifierMask = modifiers; item.image = image;
#if __MAC_OS_X_VERSION_MAX_ALLOWED >= 270000
    if (@available(macOS 27.0, *)) item.preferredImageVisibility = (NSMenuItemImageVisibility)imageVisibility;
#endif
    objc_setAssociatedObject(item, &RoleKey, role, OBJC_ASSOCIATION_COPY_NONATOMIC);
    if (item.menu == menu && index >= 0 && [menu indexOfItem:item] != index) { [menu removeItem:item]; [menu insertItem:item atIndex:MIN(index, menu.numberOfItems)]; }
  }];
}
- (void)apply:(NSDictionary *)config to:(NSMenuItem *)item {
  if (config[@"title"]) item.title = config[@"title"];
  if (config[@"enabled"]) item.enabled = [config[@"enabled"] boolValue];
  if (config[@"hidden"]) item.hidden = [config[@"hidden"] boolValue];
  if (config[@"checked"]) item.state = [config[@"checked"] boolValue] ? NSControlStateValueOn : NSControlStateValueOff;
  if ([config[@"mixed"] boolValue]) item.state = NSControlStateValueMixed;
  NSDictionary *shortcut = config[@"shortcut"];
  if (shortcut) {
    NSEventModifierFlags modifiers = [shortcut[@"modifiers"] unsignedIntegerValue];
    // Shift+letter uses AppKit's uppercase form: a key event made with +[NSEvent keyEventWithType:...] (the test
    // driver's, automation's) matches a lowercase key equivalent by its characters and ignores Shift (#450).
    NSString *key = shortcut[@"key"], *upper = key.uppercaseString;
    item.keyEquivalent = (modifiers & NSEventModifierFlagShift) && upper.length == 1 ? upper : key;
    item.keyEquivalentModifierMask = modifiers; [self claim:config for:item];
  }
  // A keyed alternate differs from its primary's modifiers; a keyless pair
  // differs by Option, the mask AppKit compares when folding alternates without key equivalents.
  if (config[@"alternate"]) {
    item.alternate = [config[@"alternate"] boolValue];
    if (item.alternate && !item.keyEquivalent.length) item.keyEquivalentModifierMask = NSEventModifierFlagOption;
  }
  if (config[@"systemImageName"] || config[@"imagePath"]) {
    NSImage *image = config[@"systemImageName"] ? [NSImage imageWithSystemSymbolName:config[@"systemImageName"] accessibilityDescription:item.title] : [[NSImage alloc] initWithContentsOfFile:config[@"imagePath"]];
    if (!image) Fail(@"E_INVALID_ARGUMENT", @"Menu image could not be loaded");
    item.image = image;
#if __MAC_OS_X_VERSION_MAX_ALLOWED >= 270000
    // AppKit 27 normally hides menu images unless the owner requests them explicitly.
    if (@available(macOS 27.0, *)) item.preferredImageVisibility = NSMenuItemImageVisibilityVisible;
#endif
  }
}
// AppKit withholds a key equivalent while another main-menu item with a different action has it
// (the template's View > Show Sidebar holds Control-Command-S). A host item yields it until the
// menu is removed; another published item makes the publication reject E_BUSY.
- (void)claim:(NSDictionary *)config for:(NSMenuItem *)item {
  NSDictionary *shortcut = config[@"shortcut"];
  if (item.keyEquivalent.length || !NSApp.mainMenu) return;
  NSString *name = config[@"id"] ?: config[@"role"];
  while (!item.keyEquivalent.length) {
    NSMenuItem *holder = KeyHolder(NSApp.mainMenu, KeyIdentity(shortcut[@"key"], [shortcut[@"modifiers"] unsignedIntegerValue]), item);
    if (!holder) Fail(@"E_NATIVE", [NSString stringWithFormat:@"AppKit did not apply the shortcut of menu item %@", name]);
    if ([self.configured containsObject:holder]) Fail(@"E_BUSY", [NSString stringWithFormat:@"Menu item %@ cannot use its shortcut: menu item %@ already has it", name, holder.identifier ?: holder.title]);
    [self save:holder]; holder.keyEquivalent = @"";
  }
}
- (void)observeMenu:(NSMenu *)menu config:(NSDictionary *)config {
  id<NSMenuDelegate> previous = menu.delegate;
  SparkMenuLifecycleDelegate *delegate = [SparkMenuLifecycleDelegate new];
  delegate.original = [previous isKindOfClass:SparkMenuLifecycleDelegate.class] ? ((SparkMenuLifecycleDelegate *)previous).original : previous;
  __weak RNNativeMenu *weakSelf = self;
  NSString *ownerId = config[@"_sparkOwner"], *itemId = config[@"id"];
  delegate.lifecycle = ^(NSMenu *openedMenu, NSString *type) {
    RNNativeMenu *module = weakSelf;
    if (module.observing) [module sendEventWithName:@"NativeMenuLifecycle" body:@{ @"ownerId": ownerId, @"itemId": itemId, @"type": type }];
  };
  menu.delegate = delegate;
  // NSMenu holds its delegate weakly; the restoration block retains both owners.
  [self.undo addObject:^{ if (menu.delegate == delegate) menu.delegate = previous; }];
}
- (void)install:(NSArray *)configs into:(NSMenu *)menu root:(BOOL)root {
  for (NSDictionary *config in configs) {
    if ([config[@"separator"] boolValue]) {
      NSMenuItem *item = NSMenuItem.separatorItem; [menu addItem:item]; [self.undo addObject:^{ if (item.menu) [item.menu removeItem:item]; }]; continue;
    }
    NSDictionary *target = config[@"target"];
    NSMenuItem *item = Find(menu, target ?: @{ @"id": config[@"id"] }, target && !root);
    BOOL retained = root && item && [self.retainedRoots containsObject:item];
    BOOL existing = item && !retained;
    if (target && !existing && !(root && target[@"menu"])) Fail(@"E_NOT_FOUND", @"Menu target was not found");
    if (existing) [self save:item];
    else {
      if (!retained) {
        NSString *label = config[@"title"] ?: config[@"role"];
        item = [[NSMenuItem alloc] initWithTitle:label action:nil keyEquivalent:@""];
        item.identifier = config[@"id"];
        if (root && target[@"menu"]) objc_setAssociatedObject(item, &LocationKey, target[@"menu"], OBJC_ASSOCIATION_COPY_NONATOMIC);
        [menu insertItem:item atIndex:[self index:config[@"placement"] inMenu:menu]];
      }
      __weak RNNativeMenu *weakSelf = self;
      [self.undo addObject:^{ if (item.menu && ![weakSelf.retainedRoots containsObject:item]) [item.menu removeItem:item]; }];
      [self.created addObject:item];
    }
    [self.configured addObject:item];
    if (config[@"items"]) {
      if (existing && !item.submenu) Fail(@"E_INVALID_ARGUMENT", @"Submenu target is not a submenu");
      if (!item.submenu) item.submenu = [[NSMenu alloc] initWithTitle:item.title];
      if (root && [target[@"menu"] isEqual:@"help"] && NSApp.helpMenu != item.submenu) {
        NSMenu *previousHelp = NSApp.helpMenu, *helpMenu = item.submenu;
        NSApp.helpMenu = helpMenu;
        [self.undo addObject:^{ if (NSApp.helpMenu == helpMenu) NSApp.helpMenu = previousHelp; }];
      }
      if ([config[@"_sparkLifecycle"] boolValue]) [self observeMenu:item.submenu config:config];
      // A native root located by target keeps its title, which the system localizes (#449);
      // the label names only a root Spark creates.
      NSMutableDictionary *applied = config.mutableCopy;
      if (root && target[@"menu"] && ![self.created containsObject:item]) [applied removeObjectForKey:@"title"];
      [self apply:applied to:item];
      [self install:config[@"items"] into:item.submenu root:NO];
    } else {
      if (item.submenu && ![config[@"role"] isEqual:@"services"]) Fail(@"E_INVALID_ARGUMENT", @"An action cannot replace a submenu; target it with a submenu item");
      NSString *oldRole = Role(item); if (oldRole) objc_setAssociatedObject(item, &RoleKey, oldRole, OBJC_ASSOCIATION_COPY_NONATOMIC);
      if (config[@"role"]) {
        NSString *role = config[@"role"];
        if ([role isEqual:@"services"]) {
          if (!existing) Fail(@"E_UNSUPPORTED_OPTION", @"Services must target the native services submenu");
        } else {
          item.action = NSSelectorFromString(RoleSelectors()[role]); item.target = nil;
          objc_setAssociatedObject(item, &RoleKey, role, OBJC_ASSOCIATION_COPY_NONATOMIC);
        }
      } else {
        item.action = @selector(selected:); item.target = self;
        item.representedObject = @{ @"ownerId": config[@"_sparkOwner"], @"itemId": config[@"id"] };
      }
      [self apply:config to:item];
      if (config[@"role"] && !item.enabled) item.action = nil;
    }
    if (existing && config[@"placement"]) {
      NSMenu *parent = item.menu;
      // Resolve before removal so self-target placement remains a no-op.
      NSInteger old = [parent indexOfItem:item], position = [self index:config[@"placement"] inMenu:parent];
      [parent removeItem:item]; if (old < position) position--; [parent insertItem:item atIndex:position];
    }
  }
}
- (void)validateAlternates:(NSMenu *)menu {
  NSMenuItem *primary = nil;
  for (NSMenuItem *item in menu.itemArray) {
    if (item.submenu) [self validateAlternates:item.submenu];
    if (item.hidden) continue;
    if (item.alternate && [self.configured containsObject:item]) {
      if (!primary || primary.separatorItem || primary.submenu || primary.alternate)
        Fail(@"E_INVALID_ARGUMENT", @"An alternate must directly follow a visible non-alternate command");
      if (![primary.keyEquivalent.lowercaseString isEqual:item.keyEquivalent.lowercaseString] ||
          (item.keyEquivalent.length && [KeyIdentity(primary.keyEquivalent, primary.keyEquivalentModifierMask) isEqual:KeyIdentity(item.keyEquivalent, item.keyEquivalentModifierMask)]))
        Fail(@"E_INVALID_ARGUMENT", @"An alternate must use its primary's shortcut key with different modifiers");
    }
    primary = item;
  }
}
- (void)publish:(NSString *)json resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject {
  RCTExecuteOnMainQueue(^{
    NSError *error = nil; id value = [NSJSONSerialization JSONObjectWithData:[json dataUsingEncoding:NSUTF8StringEncoding] options:0 error:&error];
    if (![value isKindOfClass:NSArray.class]) { reject(@"E_INVALID_ARGUMENT", @"Expected menu array", error); return; }
    if (!NSApp.mainMenu) { reject(@"E_UNAVAILABLE", @"Native application menu is unavailable", nil); return; }
    if ([value isEqual:self.published]) { resolve(nil); return; }
    [self identifyNativeMenus];
    NSArray *previous = self.published, *order = NSApp.mainMenu.itemArray;
    NSSet<NSMenuItem *> *roots = [self retainableRoots:value];
    self.retainedRoots = roots;
    [self restore];
    @try {
      [self install:value into:NSApp.mainMenu root:YES];
      // Kept roots can disturb replayed native placements. The placements are unchanged, so rebuild if the order moved.
      if (roots.count && ![NSApp.mainMenu.itemArray isEqual:order]) {
        self.retainedRoots = nil;
        [self restore];
        [self install:value into:NSApp.mainMenu root:YES];
      }
      [self validateAlternates:NSApp.mainMenu]; self.published = value; self.retainedRoots = nil; resolve(nil);
    }
    @catch (NSException *failure) {
      self.retainedRoots = nil;
      [self restore];
      for (NSMenuItem *root in roots) if (root.menu) [root.menu removeItem:root];
      @try { [self install:previous into:NSApp.mainMenu root:YES]; }
      @catch (NSException *rollback) { [self restore]; self.published = @[]; reject(@"E_NATIVE", [NSString stringWithFormat:@"Menu publication failed (%@); restoring previous menus also failed (%@)", failure.reason, rollback.reason], nil); return; }
      reject([failure.name hasPrefix:@"E_"] ? failure.name : @"E_NATIVE", failure.reason, nil);
    }
  });
}
- (void)selected:(NSMenuItem *)sender { if (sender.enabled && !sender.hidden) [self sendEventWithName:@"NativeMenuAction" body:sender.representedObject]; }
- (BOOL)validateMenuItem:(NSMenuItem *)item { return item.enabled; }
- (void)invalidate { RCTExecuteOnMainQueue(^{ [self restore]; self.published = @[]; }); [super invalidate]; }
@end
