#import "hands.h"
#import <AppKit/AppKit.h>
#import <ApplicationServices/ApplicationServices.h>
#import <Carbon/Carbon.h>
#include <atomic>
#include <mutex>
#include <unistd.h>

static const int64_t kBrokTag = 0x42524f4b;
static const NSUInteger kMaxNodes = 7000, kMaxItems = 450;
static const double kTreeSeconds = 1.8;

static std::mutex gLock;
static NSArray *gElements = nil;
static NSArray *gSpots = nil;
static std::atomic<int> gClicks{0}, gKeys{0}, gEscapes{0};
static std::atomic<double> gLastMove{0};
static std::atomic<double> gLastUser{0}, gClickX{0}, gClickY{0};
static std::atomic<int> gClickSeq{0};
static std::atomic<double> gScrollX{0}, gScrollY{0}, gScrollAtX{0}, gScrollAtY{0};
static std::atomic<int> gRoughScrolls{0};
static id gMonitor = nil;
static BOOL interrupted() { return gEscapes.load() || gClicks.load() || gKeys.load(); }

static NSString *text(id v) { return [v isKindOfClass:[NSString class]] ? v : @""; }
static NSString *clipped(NSString *s, NSUInteger n) {
  s = [[s componentsSeparatedByCharactersInSet:NSCharacterSet.newlineCharacterSet] componentsJoinedByString:@" "];
  s = [s stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceCharacterSet];
  return s.length > n ? [[s substringToIndex:[s rangeOfComposedCharacterSequenceAtIndex:n].location] stringByAppendingString:@"…"] : s;
}

#pragma mark reading the window

static NSArray *attributes() {
  static NSArray *list = @[ @"AXRole", @"AXSubrole", @"AXTitle", @"AXDescription", @"AXValue", @"AXPosition", @"AXSize", @"AXChildren", @"AXEnabled", @"AXFocused", @"AXPlaceholderValue", @"AXSelected" ];
  return list;
}

static NSArray *readAll(AXUIElementRef el) {
  CFArrayRef out = NULL;
  if (AXUIElementCopyMultipleAttributeValues(el, (__bridge CFArrayRef)attributes(), (AXCopyMultipleAttributeOptions)0, &out) != kAXErrorSuccess || !out) return nil;
  return CFBridgingRelease(out);
}

static id attribute(AXUIElementRef el, NSString *name) {
  CFTypeRef v = NULL;
  return AXUIElementCopyAttributeValue(el, (__bridge CFStringRef)name, &v) == kAXErrorSuccess && v ? CFBridgingRelease(v) : nil;
}

static BOOL frameFrom(id position, id size, CGRect *out) {
  CGPoint p; CGSize s;
  if (!position || !size || CFGetTypeID((__bridge CFTypeRef)position) != AXValueGetTypeID() || CFGetTypeID((__bridge CFTypeRef)size) != AXValueGetTypeID()) return NO;
  if (!AXValueGetValue((__bridge AXValueRef)position, kAXValueTypeCGPoint, &p) || !AXValueGetValue((__bridge AXValueRef)size, kAXValueTypeCGSize, &s)) return NO;
  if (!isfinite(p.x) || !isfinite(p.y) || !isfinite(s.width) || !isfinite(s.height)) return NO;
  *out = CGRectMake(p.x, p.y, s.width, s.height);
  return YES;
}

static NSSet *controlRoles() {
  static NSSet *roles = [NSSet setWithArray:@[ @"AXButton", @"AXLink", @"AXTextField", @"AXTextArea", @"AXSearchField", @"AXCheckBox", @"AXRadioButton", @"AXPopUpButton", @"AXMenuButton", @"AXComboBox", @"AXSlider", @"AXMenuItem", @"AXMenuBarItem", @"AXDisclosureTriangle", @"AXIncrementor", @"AXRow", @"AXTab", @"AXSwitch" ]];
  return roles;
}
static NSSet *clipRoles() {
  static NSSet *roles = [NSSet setWithArray:@[ @"AXScrollArea", @"AXWebArea", @"AXWindow", @"AXSheet" ]];
  return roles;
}

static BOOL pressable(AXUIElementRef el) {
  CFArrayRef names = NULL;
  if (AXUIElementCopyActionNames(el, &names) != kAXErrorSuccess || !names) return NO;
  return [(NSArray *)CFBridgingRelease(names) containsObject:(__bridge NSString *)kAXPressAction];
}

static void gatherText(AXUIElementRef el, NSMutableArray *parts, int depth, int *budget) {
  if (depth > 7 || --*budget < 0 || parts.count > 8) return;
  NSArray *a = readAll(el);
  if (!a) return;
  NSString *own = [text(a[0]) isEqualToString:@"AXStaticText"] ? text(a[4]) : (text(a[2]).length ? text(a[2]) : text(a[3]));
  if (own.length) { if (![parts containsObject:own]) [parts addObject:own]; return; }
  if ([a[7] isKindOfClass:[NSArray class]]) for (id kid in a[7]) gatherText((__bridge AXUIElementRef)kid, parts, depth + 1, budget);
}

static NSString *valueOf(NSArray *a) {
  if ([text(a[1]) isEqualToString:@"AXSecureTextField"]) return @"";
  return [a[4] isKindOfClass:[NSNumber class]] ? [a[4] stringValue] : text(a[4]);
}

static NSString *labelOf(NSArray *a) {
  NSString *label = text(a[2]).length ? text(a[2]) : text(a[3]).length ? text(a[3]) : text(a[10]);
  if (!label.length && !valueOf(a).length && [a[7] isKindOfClass:[NSArray class]]) {
    NSMutableArray *parts = [NSMutableArray array]; int budget = 40;
    for (id kid in a[7]) gatherText((__bridge AXUIElementRef)kid, parts, 0, &budget);
    label = [parts componentsJoinedByString:@" · "];
  }
  return clipped(label, 160);
}

typedef struct { NSUInteger nodes; NSUInteger hidden; CFAbsoluteTime until; __unsafe_unretained NSMutableArray *elements; __unsafe_unretained NSMutableArray *spots; } Walk;

static void walk(AXUIElementRef el, CGRect clip, BOOL named, int depth, Walk *w, NSMutableArray *items) {
  if (depth > 90 || ++w->nodes > kMaxNodes || items.count >= kMaxItems || CFAbsoluteTimeGetCurrent() > w->until) return;
  NSArray *a = readAll(el);
  if (!a) return;
  NSString *role = text(a[0]), *subrole = text(a[1]);
  CGRect r = CGRectZero;
  BOOL framed = frameFrom(a[5], a[6], &r);
  BOOL seen = framed && r.size.width > 1 && r.size.height > 1 && CGRectIntersectsRect(r, clip);
  BOOL control = [controlRoles() containsObject:role];
  if (!control && seen && ([role isEqualToString:@"AXGroup"] || [role isEqualToString:@"AXImage"])) control = pressable(el) && r.size.height < 400;
  if (control && framed && !seen) w->hidden++;
  BOOL isText = [role isEqualToString:@"AXStaticText"] || [role isEqualToString:@"AXHeading"];
  if (seen && (control || (isText && !named))) {
    BOOL secure = [subrole isEqualToString:@"AXSecureTextField"];
    NSString *label = labelOf(a), *value = isText ? @"" : valueOf(a);
    if (isText && text(a[4]).length) label = clipped(text(a[4]), 600);
    if (label.length || value.length || (control && ![role isEqualToString:@"AXGroup"] && ![role isEqualToString:@"AXImage"])) {
      CGRect v = CGRectIntersection(r, clip);
      NSMutableDictionary *item = [@{ @"role": [role hasPrefix:@"AX"] ? [role substringFromIndex:2] : role, @"label": label, @"x": @(round(CGRectGetMidX(v))), @"y": @(round(CGRectGetMidY(v))), @"w": @(round(v.size.width)), @"h": @(round(v.size.height)) } mutableCopy];
      if (value.length) item[@"value"] = clipped(value, 400);
      if (secure) item[@"secure"] = @YES;
      if (control) { item[@"n"] = @(w->elements.count); [w->elements addObject:(__bridge id)el]; [w->spots addObject:@[ [NSValue valueWithRect:NSRectFromCGRect(r)], [NSValue valueWithRect:NSRectFromCGRect(v)] ]]; }
      if ([a[8] isKindOfClass:[NSNumber class]] && ![a[8] boolValue]) item[@"off"] = @YES;
      if ([a[9] isKindOfClass:[NSNumber class]] && [a[9] boolValue]) item[@"focused"] = @YES;
      if ([a[11] isKindOfClass:[NSNumber class]] && [a[11] boolValue]) item[@"selected"] = @YES;
      [items addObject:item];
      if (control && label.length) named = YES;
    }
  }
  if (isText || [role isEqualToString:@"AXMenuBar"]) return;
  if (framed && [clipRoles() containsObject:role]) clip = CGRectIntersection(clip, r);
  if (![a[7] isKindOfClass:[NSArray class]]) return;
  for (id kid in a[7]) walk((__bridge AXUIElementRef)kid, clip, named, depth + 1, w, items);
}

static NSArray *placed(NSArray *items, NSString *place) {
  for (NSMutableDictionary *i in items) i[@"place"] = place;
  return items;
}

static NSArray *systemItems(pid_t front, NSMutableArray *elements, NSMutableArray *spots) {
  NSMutableArray *panel = [NSMutableArray array], *bar = [NSMutableArray array];
  for (NSString *bundle in @[ @"com.apple.controlcenter", @"com.apple.systemuiserver" ]) {
    NSRunningApplication *owner = [NSRunningApplication runningApplicationsWithBundleIdentifier:bundle].firstObject;
    if (!owner || owner.processIdentifier == front) continue;
    id sys = CFBridgingRelease(AXUIElementCreateApplication(owner.processIdentifier));
    AXUIElementRef sx = (__bridge AXUIElementRef)sys;
    AXUIElementSetMessagingTimeout(sx, 0.5);
    Walk w = { 0, 0, CFAbsoluteTimeGetCurrent() + 0.6, elements, spots };
    for (id win in attribute(sx, @"AXWindows") ?: @[]) walk((__bridge AXUIElementRef)win, CGRectInfinite, NO, 0, &w, panel);
    id extras = attribute(sx, @"AXExtrasMenuBar");
    if (extras) for (id kid in attribute((__bridge AXUIElementRef)extras, @"AXChildren") ?: @[]) walk((__bridge AXUIElementRef)kid, CGRectInfinite, NO, 0, &w, bar);
  }
  return [placed(panel, @"panel") arrayByAddingObjectsFromArray:placed(bar, @"menu bar")];
}

static id opTree(NSDictionary *a) {
  pid_t pid = [a[@"pid"] intValue];
  if (pid <= 0) return @{ @"error": @"No app." };
  if (!AXIsProcessTrusted()) return @{ @"error": @"accessibility" };
  id app = CFBridgingRelease(AXUIElementCreateApplication(pid));
  AXUIElementRef ax = (__bridge AXUIElementRef)app;
  AXUIElementSetMessagingTimeout(ax, 1.0);
  AXUIElementSetAttributeValue(ax, CFSTR("AXManualAccessibility"), kCFBooleanTrue);
  AXUIElementSetAttributeValue(ax, CFSTR("AXEnhancedUserInterface"), kCFBooleanTrue);
  NSMutableArray *items = [NSMutableArray array], *elements = [NSMutableArray array], *spots = [NSMutableArray array];
  Walk w = { 0, 0, CFAbsoluteTimeGetCurrent() + kTreeSeconds, elements, spots };
  NSMutableDictionary *out = [NSMutableDictionary dictionary];
  for (id kid in attribute(ax, @"AXChildren") ?: @[]) if ([text(attribute((__bridge AXUIElementRef)kid, @"AXRole")) isEqualToString:@"AXMenu"]) walk((__bridge AXUIElementRef)kid, CGRectInfinite, NO, 0, &w, items);
  id win = attribute(ax, @"AXFocusedWindow") ?: attribute(ax, @"AXMainWindow") ?: [attribute(ax, @"AXWindows") firstObject];
  if (win) {
    AXUIElementRef wx = (__bridge AXUIElementRef)win;
    CGRect r;
    if (frameFrom(attribute(wx, @"AXPosition"), attribute(wx, @"AXSize"), &r)) {
      out[@"window"] = @{ @"x": @(r.origin.x), @"y": @(r.origin.y), @"w": @(r.size.width), @"h": @(r.size.height) };
      walk(wx, r, NO, 0, &w, items);
    }
    out[@"title"] = text(attribute(wx, @"AXTitle"));
  }
  NSMutableArray *menus = [NSMutableArray array];
  id bar = attribute(ax, @"AXMenuBar");
  if (bar) for (id m in attribute((__bridge AXUIElementRef)bar, @"AXChildren") ?: @[]) { NSString *t = text(attribute((__bridge AXUIElementRef)m, @"AXTitle")); if (t.length && ![t isEqualToString:@"Apple"]) [menus addObject:t]; }
  [items addObjectsFromArray:systemItems(pid, elements, spots)];
  gElements = elements; gSpots = spots;
  out[@"menus"] = menus; out[@"items"] = items; out[@"hidden"] = @(w.hidden); out[@"nodes"] = @(w.nodes);
  return out;
}

static id opRelease(NSDictionary *a) {
  for (id pid in [a[@"pids"] isKindOfClass:[NSArray class]] ? a[@"pids"] : @[]) {
    id app = CFBridgingRelease(AXUIElementCreateApplication([pid intValue]));
    AXUIElementSetMessagingTimeout((__bridge AXUIElementRef)app, 1.0);
    AXUIElementSetAttributeValue((__bridge AXUIElementRef)app, CFSTR("AXEnhancedUserInterface"), kCFBooleanFalse);
  }
  gElements = nil; gSpots = nil;
  return @{ @"ok": @YES };
}

static id opOnScreen(NSDictionary *a) {
  NSMutableSet *out = [NSMutableSet set];
  for (NSDictionary *w in (NSArray *)CFBridgingRelease(CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements, kCGNullWindowID))) {
    CGRect r;
    if (![w[(id)kCGWindowAlpha] doubleValue] || !CGRectMakeWithDictionaryRepresentation((CFDictionaryRef)w[(id)kCGWindowBounds], &r) || r.size.width < 120 || r.size.height < 80) continue;
    NSString *bundle = [NSRunningApplication runningApplicationWithProcessIdentifier:[w[(id)kCGWindowOwnerPID] intValue]].bundleIdentifier;
    if (bundle) [out addObject:bundle];
  }
  return @{ @"bundles": out.allObjects };
}

static id opRunning(NSDictionary *a) {
  NSMutableArray *out = [NSMutableArray array];
  for (NSRunningApplication *r in NSWorkspace.sharedWorkspace.runningApplications)
    if (r.activationPolicy == NSApplicationActivationPolicyRegular && r.processIdentifier != getpid()) [out addObject:@{ @"name": r.localizedName ?: @"", @"pid": @(r.processIdentifier), @"bundleId": r.bundleIdentifier ?: @"" }];
  return out;
}

#pragma mark acting

static CGEventSourceRef brokSource() {
  CGEventSourceRef s = CGEventSourceCreate(kCGEventSourceStatePrivate);
  if (s) CGEventSourceSetUserData(s, kBrokTag);
  return s;
}
static void postTo(pid_t pid, CGEventRef e) { if (!e) return; CGEventSetIntegerValueField(e, kCGEventSourceUserData, kBrokTag); CGEventPostToPid(pid, e); CFRelease(e); }
static void post(CGEventRef e) { if (!e) return; CGEventSetIntegerValueField(e, kCGEventSourceUserData, kBrokTag); CGEventPost(kCGHIDEventTap, e); CFRelease(e); }

static void mouseTo(CGEventSourceRef s, CGPoint p) { post(CGEventCreateMouseEvent(s, kCGEventMouseMoved, p, kCGMouseButtonLeft)); usleep(25000); }

static void clickAt(CGPoint p, int count, BOOL right) {
  CGEventSourceRef s = brokSource();
  CGMouseButton b = right ? kCGMouseButtonRight : kCGMouseButtonLeft;
  mouseTo(s, p);
  for (int i = 1; i <= count; i++) {
    CGEventRef down = CGEventCreateMouseEvent(s, right ? kCGEventRightMouseDown : kCGEventLeftMouseDown, p, b);
    CGEventSetIntegerValueField(down, kCGMouseEventClickState, i); post(down);
    usleep(30000);
    CGEventRef up = CGEventCreateMouseEvent(s, right ? kCGEventRightMouseUp : kCGEventLeftMouseUp, p, b);
    CGEventSetIntegerValueField(up, kCGMouseEventClickState, i); post(up);
    usleep(40000);
  }
  if (s) CFRelease(s);
}

static AXUIElementRef elementNumbered(NSDictionary *a) {
  NSInteger n = a[@"n"] ? [a[@"n"] integerValue] : -1;
  return n >= 0 && n < (NSInteger)gElements.count ? (__bridge AXUIElementRef)gElements[n] : NULL;
}

static BOOL isSecure(AXUIElementRef el) { return el && [text(attribute(el, @"AXSubrole")) isEqualToString:@"AXSecureTextField"]; }

static id opPress(NSDictionary *a) {
  AXUIElementRef el = elementNumbered(a);
  if (!el) return @{ @"error": @"That number is not on the screen any more." };
  AXError e = AXUIElementPerformAction(el, kAXPressAction);
  return e == kAXErrorSuccess ? @{ @"ok": @YES } : @{ @"ok": @NO, @"code": @(e) };
}

static id opFocusField(NSDictionary *a) {
  AXUIElementRef el = elementNumbered(a);
  if (!el) return @{ @"error": @"That number is not on the screen any more." };
  if (isSecure(el)) return @{ @"error": @"secure" };
  AXUIElementSetAttributeValue(el, kAXFocusedAttribute, kCFBooleanTrue);
  usleep(60000);
  id f = attribute(el, @"AXFocused");
  return @{ @"ok": @([f isKindOfClass:[NSNumber class]] && [f boolValue]) };
}

static id describe(AXUIElementRef el) {
  NSArray *v = el ? readAll(el) : nil;
  if (!v) return @{};
  NSString *label = labelOf(v);
  if (!label.length && [text(v[0]) isEqualToString:@"AXStaticText"]) label = clipped(text(v[4]), 160);
  return @{ @"role": [text(v[0]) hasPrefix:@"AX"] ? [text(v[0]) substringFromIndex:2] : @"", @"label": label, @"secure": @([text(v[1]) isEqualToString:@"AXSecureTextField"]) };
}

static id opWhere(NSDictionary *a) {
  AXUIElementRef el = elementNumbered(a);
  CGRect r;
  if (!el || !frameFrom(attribute(el, @"AXPosition"), attribute(el, @"AXSize"), &r)) return @{ @"error": @"That number is not on the screen any more." };
  NSArray *spot = gSpots[[a[@"n"] integerValue]];
  CGRect before = NSRectToCGRect([spot[0] rectValue]), visible = NSRectToCGRect([spot[1] rectValue]);
  CGRect v = CGRectEqualToRect(before, r) ? visible : r;
  NSMutableDictionary *out = [describe(el) mutableCopy];
  out[@"x"] = @(CGRectGetMidX(v)); out[@"y"] = @(CGRectGetMidY(v));
  return out;
}

static id spotWithFrame(AXUIElementRef el) {
  NSMutableDictionary *d = [describe(el) mutableCopy];
  CGRect r;
  if (el && frameFrom(attribute(el, @"AXPosition"), attribute(el, @"AXSize"), &r)) d[@"frame"] = @[ @(r.origin.x), @(r.origin.y), @(r.size.width), @(r.size.height) ];
  return d;
}

static id describeSpot(AXUIElementRef hit) {
  id at = (__bridge id)hit;
  for (int up = 0; at && up < 6; up++) {
    AXUIElementRef el = (__bridge AXUIElementRef)at;
    NSString *role = text(attribute(el, @"AXRole"));
    if ([controlRoles() containsObject:role] || (([role isEqualToString:@"AXGroup"] || [role isEqualToString:@"AXImage"]) && pressable(el))) return spotWithFrame(el);
    if ([clipRoles() containsObject:role]) break;
    at = attribute(el, @"AXParent");
  }
  return spotWithFrame(hit);
}

static id opFocused(NSDictionary *a) {
  id app = CFBridgingRelease(AXUIElementCreateApplication([a[@"pid"] intValue]));
  id f = attribute((__bridge AXUIElementRef)app, @"AXFocusedUIElement");
  NSMutableDictionary *out = [describe((__bridge AXUIElementRef)f) mutableCopy];
  id win = attribute((__bridge AXUIElementRef)app, @"AXFocusedWindow"), button = win ? attribute((__bridge AXUIElementRef)win, @"AXDefaultButton") : nil;
  if (button) out[@"defaultButton"] = describe((__bridge AXUIElementRef)button)[@"label"] ?: @"";
  out[@"secureInput"] = @(IsSecureEventInputEnabled());
  NSString *whole = [out[@"secure"] boolValue] || IsSecureEventInputEnabled() ? nil : text(attribute((__bridge AXUIElementRef)f, @"AXValue"));
  if (whole.length) out[@"tail"] = whole.length > 400 ? [whole substringFromIndex:[whole rangeOfComposedCharacterSequenceAtIndex:whole.length - 400].location] : whole;
  CGRect fr;
  if (f && frameFrom(attribute((__bridge AXUIElementRef)f, @"AXPosition"), attribute((__bridge AXUIElementRef)f, @"AXSize"), &fr)) out[@"frame"] = @{ @"x": @(fr.origin.x), @"y": @(fr.origin.y), @"w": @(fr.size.width), @"h": @(fr.size.height) };
  NSString *picked = text(attribute((__bridge AXUIElementRef)f, @"AXSelectedText"));
  if (picked.length && ![out[@"secure"] boolValue] && !IsSecureEventInputEnabled()) out[@"selected"] = picked.length > 3000 ? [picked substringToIndex:[picked rangeOfComposedCharacterSequenceAtIndex:3000].location] : picked;
  return out;
}

static id opAt(NSDictionary *a) {
  CGPoint p = CGPointMake([a[@"x"] doubleValue], [a[@"y"] doubleValue]);
  NSArray *wins = CFBridgingRelease(CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements, kCGNullWindowID));
  pid_t owner = 0;
  for (NSDictionary *w in wins) {
    CGRect r;
    if (![w[(id)kCGWindowAlpha] doubleValue] || !CGRectMakeWithDictionaryRepresentation((CFDictionaryRef)w[(id)kCGWindowBounds], &r) || !CGRectContainsPoint(r, p)) continue;
    if ([w[(id)kCGWindowOwnerPID] intValue] == getpid() && [w[(id)kCGWindowLayer] intValue] > 0) continue;
    if ([w[(id)kCGWindowOwnerName] isEqual:@"Window Server"]) continue;
    owner = [w[(id)kCGWindowOwnerPID] intValue]; break;
  }
  if (!owner) return @{ @"pid": @0 };
  id app = CFBridgingRelease(AXUIElementCreateApplication(owner));
  AXUIElementRef hit = NULL;
  AXUIElementSetMessagingTimeout((__bridge AXUIElementRef)app, 0.5);
  AXUIElementCopyElementAtPosition((__bridge AXUIElementRef)app, p.x, p.y, &hit);
  NSMutableDictionary *out = [describeSpot(hit) mutableCopy];
  if (hit) CFRelease(hit);
  out[@"pid"] = @(owner); out[@"own"] = @(owner == getpid());
  return out;
}

static id opClick(NSDictionary *a) {
  clickAt(CGPointMake([a[@"x"] doubleValue], [a[@"y"] doubleValue]), MAX(1, MIN(3, [a[@"count"] intValue])), [a[@"right"] boolValue]);
  return @{ @"ok": @YES };
}

static BOOL frameOf(AXUIElementRef el, CGRect *r) { return frameFrom(attribute(el, @"AXPosition"), attribute(el, @"AXSize"), r); }

static pid_t topOwnerAt(CGPoint p) {
  for (NSDictionary *w in (NSArray *)CFBridgingRelease(CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements, kCGNullWindowID))) {
    CGRect r;
    if (![w[(id)kCGWindowAlpha] doubleValue] || !CGRectMakeWithDictionaryRepresentation((CFDictionaryRef)w[(id)kCGWindowBounds], &r) || !CGRectContainsPoint(r, p)) continue;
    if ([w[(id)kCGWindowOwnerPID] intValue] == getpid() && [w[(id)kCGWindowLayer] intValue] > 0) continue;
    if ([w[(id)kCGWindowOwnerName] isEqual:@"Window Server"]) continue;
    return [w[(id)kCGWindowOwnerPID] intValue];
  }
  return 0;
}

static NSUInteger windowsOf(pid_t pid) {
  id app = CFBridgingRelease(AXUIElementCreateApplication(pid));
  AXUIElementSetMessagingTimeout((__bridge AXUIElementRef)app, 0.5);
  return [attribute((__bridge AXUIElementRef)app, @"AXWindows") count];
}

static BOOL opened(pid_t owner, NSUInteger before) {
  for (int i = 0; i < 8; i++) { usleep(80000); if (windowsOf(owner) > before) return YES; }
  return NO;
}

static id opBarClick(NSDictionary *a) {
  AXUIElementRef el = elementNumbered(a);
  CGRect r;
  if (!el || !frameOf(el, &r)) return @{ @"error": @"That number is not on the screen any more." };
  pid_t owner = 0;
  AXUIElementGetPid(el, &owner);
  CGEventSourceRef s = brokSource();
  for (int i = 0; i < 25 && r.origin.y < 0 && !interrupted(); i++) {
    mouseTo(s, CGPointMake(CGRectGetMidX(r) + (i % 2), i % 2));
    usleep(70000);
    if (!frameOf(el, &r)) break;
  }
  for (int i = 0; i < 10; i++) {
    CGRect last = r;
    mouseTo(s, CGPointMake(CGRectGetMidX(r), 1));
    usleep(60000);
    if (!frameOf(el, &r) || CGRectEqualToRect(r, last)) break;
  }
  if (s) CFRelease(s);
  if (r.origin.y < 0) return @{ @"error": @"The menu bar did not come down." };
  NSUInteger before = windowsOf(owner);
  if (AXUIElementPerformAction(el, kAXPressAction) == kAXErrorSuccess && opened(owner, before)) return @{ @"ok": @YES };
  CGPoint c = CGPointMake(CGRectGetMidX(r), CGRectGetMidY(r));
  if (topOwnerAt(c) != owner) return @{ @"error": @"Something covers that menu bar icon." };
  clickAt(c, 1, NO);
  return opened(owner, before) ? @{ @"ok": @YES } : @{ @"ok": @YES, @"note": @"No panel opened." };
}

static id opDrag(NSDictionary *a) {
  CGPoint from = CGPointMake([a[@"x"] doubleValue], [a[@"y"] doubleValue]), to = CGPointMake([a[@"toX"] doubleValue], [a[@"toY"] doubleValue]);
  CGEventSourceRef s = brokSource();
  mouseTo(s, from);
  post(CGEventCreateMouseEvent(s, kCGEventLeftMouseDown, from, kCGMouseButtonLeft)); usleep(120000);
  CGPoint at = from; int i = 1;
  for (; i <= 20 && !interrupted(); i++) { at = CGPointMake(from.x + (to.x - from.x) * i / 20, from.y + (to.y - from.y) * i / 20); post(CGEventCreateMouseEvent(s, kCGEventLeftMouseDragged, at, kCGMouseButtonLeft)); usleep(14000); }
  usleep(120000);
  post(CGEventCreateMouseEvent(s, kCGEventLeftMouseUp, at, kCGMouseButtonLeft));
  if (s) CFRelease(s);
  return @{ @"ok": @YES, @"cut": @(i <= 20) };
}

static id opScroll(NSDictionary *a) {
  CGEventSourceRef s = brokSource();
  mouseTo(s, CGPointMake([a[@"x"] doubleValue], [a[@"y"] doubleValue]));
  int left = MAX(-5000, MIN(5000, [a[@"dy"] intValue]));
  while (left != 0 && !interrupted()) {
    int step = abs(left) > 120 ? (left > 0 ? 120 : -120) : left;
    post(CGEventCreateScrollWheelEvent(s, kCGScrollEventUnitPixel, 1, -step));
    left -= step; usleep(12000);
  }
  if (s) CFRelease(s);
  return @{ @"ok": @YES, @"cut": @(left != 0) };
}

static id opType(NSDictionary *a) {
  if (IsSecureEventInputEnabled()) return @{ @"error": @"secure" };
  NSString *str = text(a[@"text"]);
  CGEventSourceRef s = brokSource();
  NSUInteger at = 0;
  while (at < str.length && !interrupted()) {
    NSUInteger end = MIN(at + 16, str.length);
    if (end < str.length) { NSRange r = [str rangeOfComposedCharacterSequenceAtIndex:end]; if (r.location < end && r.location > at) end = r.location; }
    UniChar buf[16]; NSRange part = NSMakeRange(at, end - at);
    [str getCharacters:buf range:part];
    for (int down = 1; down >= 0; down--) { CGEventRef e = CGEventCreateKeyboardEvent(s, 0, down); CGEventSetFlags(e, (CGEventFlags)0); CGEventKeyboardSetUnicodeString(e, part.length, buf); post(e); }
    at = end; usleep(6000);
  }
  if (s) CFRelease(s);
  return @{ @"ok": @YES, @"typed": @(at), @"cut": @(at < str.length) };
}

static id opKey(NSDictionary *a) {
  static NSDictionary *codes = @{ @"a":@0,@"s":@1,@"d":@2,@"f":@3,@"h":@4,@"g":@5,@"z":@6,@"x":@7,@"c":@8,@"v":@9,@"b":@11,@"q":@12,@"w":@13,@"e":@14,@"r":@15,@"y":@16,@"t":@17,@"1":@18,@"2":@19,@"3":@20,@"4":@21,@"6":@22,@"5":@23,@"=":@24,@"+":@24,@"9":@25,@"7":@26,@"-":@27,@"8":@28,@"0":@29,@"]":@30,@"o":@31,@"u":@32,@"[":@33,@"i":@34,@"p":@35,@"l":@37,@"j":@38,@"'":@39,@"k":@40,@";":@41,@"\\":@42,@",":@43,@"/":@44,@"n":@45,@"m":@46,@".":@47,@"`":@50,
    @"return":@36,@"enter":@36,@"tab":@48,@"space":@49,@"backspace":@51,@"delete":@51,@"escape":@53,@"esc":@53,@"forwarddelete":@117,@"home":@115,@"end":@119,@"pageup":@116,@"pagedown":@121,@"left":@123,@"right":@124,@"down":@125,@"up":@126,@"f5":@96 };
  static NSDictionary *mods = @{ @"cmd":@(kCGEventFlagMaskCommand),@"command":@(kCGEventFlagMaskCommand),@"shift":@(kCGEventFlagMaskShift),@"alt":@(kCGEventFlagMaskAlternate),@"option":@(kCGEventFlagMaskAlternate),@"ctrl":@(kCGEventFlagMaskControl),@"control":@(kCGEventFlagMaskControl) };
  uint64_t flags = 0; NSNumber *code = nil;
  for (NSString *part in [[text(a[@"keys"]) lowercaseString] componentsSeparatedByString:@"+"]) {
    NSString *k = [part stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceCharacterSet];
    if (mods[k]) flags |= [mods[k] unsignedLongLongValue]; else if (codes[k]) code = codes[k]; else if (k.length) return @{ @"error": [@"Unknown key " stringByAppendingString:k] };
  }
  if (!code) return @{ @"error": @"No key given." };
  pid_t pid = [a[@"pid"] intValue];
  CGEventSourceRef s = brokSource();
  for (int down = 1; down >= 0; down--) { CGEventRef e = CGEventCreateKeyboardEvent(s, [code unsignedShortValue], down); CGEventSetFlags(e, (CGEventFlags)flags); if (pid > 0) postTo(pid, e); else post(e); usleep(16000); }
  if (s) CFRelease(s);
  return @{ @"ok": @YES };
}

static NSString *stringValue(AXUIElementRef el) { id v = attribute(el, @"AXValue"); return [v isKindOfClass:[NSString class]] ? v : nil; }

static BOOL setValue(AXUIElementRef el, NSString *want) {
  if (AXUIElementSetAttributeValue(el, kAXValueAttribute, (__bridge CFStringRef)want) != kAXErrorSuccess) return NO;
  usleep(60000);
  return [stringValue(el) isEqualToString:want];
}

static BOOL changedTo(AXUIElementRef el, NSString *before, NSString *str) {
  for (int i = 0; i < 4; i++) {
    usleep(60000);
    NSString *after = stringValue(el);
    if (after && ![after isEqualToString:before] && [after containsString:str]) return YES;
  }
  return NO;
}

static void keysTo(pid_t pid, NSString *str) {
  CGEventSourceRef s = brokSource();
  NSUInteger at = 0;
  while (at < str.length && !gEscapes.load()) {
    NSUInteger end = MIN(at + 16, str.length);
    if (end < str.length) { NSRange r = [str rangeOfComposedCharacterSequenceAtIndex:end]; if (r.location < end && r.location > at) end = r.location; }
    UniChar buf[16]; NSRange part = NSMakeRange(at, end - at);
    [str getCharacters:buf range:part];
    for (int down = 1; down >= 0; down--) { CGEventRef e = CGEventCreateKeyboardEvent(s, 0, down); CGEventSetFlags(e, (CGEventFlags)0); CGEventKeyboardSetUnicodeString(e, part.length, buf); postTo(pid, e); }
    at = end; usleep(6000);
  }
  if (s) CFRelease(s);
}

static id opTypeInto(NSDictionary *a) {
  pid_t pid = [a[@"pid"] intValue];
  NSString *str = text(a[@"text"]);
  BOOL replace = [a[@"replace"] boolValue];
  id app = CFBridgingRelease(AXUIElementCreateApplication(pid));
  AXUIElementSetMessagingTimeout((__bridge AXUIElementRef)app, 1.0);
  id focused = attribute((__bridge AXUIElementRef)app, @"AXFocusedUIElement");
  AXUIElementRef el = a[@"n"] ? elementNumbered(a) : (__bridge AXUIElementRef)focused;
  if (!el) return @{ @"error": @"Nothing is focused to type into. Use a focus step or give n." };
  if (isSecure(el)) return @{ @"error": @"secure" };
  BOOL isFocused = focused && CFEqual((__bridge CFTypeRef)focused, el);
  NSString *before = stringValue(el);
  if (before && !replace && AXUIElementSetAttributeValue(el, kAXSelectedTextAttribute, (__bridge CFStringRef)str) == kAXErrorSuccess && changedTo(el, before, str)) return @{ @"ok": @YES, @"how": @"insert" };
  if (isFocused) {
    if (replace && before.length) { CFRange all = CFRangeMake(0, before.length); id v = CFBridgingRelease(AXValueCreate(kAXValueTypeCFRange, &all)); AXUIElementSetAttributeValue(el, kAXSelectedTextRangeAttribute, (__bridge CFTypeRef)v); }
    keysTo(pid, str);
    if (!before || changedTo(el, before, str) || [stringValue(el) isEqualToString:str]) return @{ @"ok": @YES, @"how": @"keys" };
  }
  if (before) {
    CFRange r = CFRangeMake(0, 0);
    id range = attribute(el, @"AXSelectedTextRange");
    BOOL atEnd = !before.length || (range && AXValueGetValue((__bridge AXValueRef)range, kAXValueTypeCFRange, &r) && r.length == 0 && (NSUInteger)r.location == before.length);
    if ((replace || atEnd) && setValue(el, replace ? str : [before stringByAppendingString:str])) return @{ @"ok": @YES, @"how": @"value" };
  }
  return @{ @"error": @"front" };
}

static BOOL hasAction(AXUIElementRef el, NSString *name) {
  CFArrayRef names = NULL;
  if (AXUIElementCopyActionNames(el, &names) != kAXErrorSuccess || !names) return NO;
  return [(NSArray *)CFBridgingRelease(names) containsObject:name];
}

static id opScrollIn(NSDictionary *a) {
  pid_t pid = [a[@"pid"] intValue];
  double dy = [a[@"dy"] doubleValue];
  id app = CFBridgingRelease(AXUIElementCreateApplication(pid));
  AXUIElementSetMessagingTimeout((__bridge AXUIElementRef)app, 1.0);
  AXUIElementRef hit = NULL;
  AXUIElementCopyElementAtPosition((__bridge AXUIElementRef)app, [a[@"x"] doubleValue], [a[@"y"] doubleValue], &hit);
  id at = hit ? CFBridgingRelease(hit) : nil;
  for (int up = 0; at && up < 30; up++) {
    AXUIElementRef el = (__bridge AXUIElementRef)at;
    if ([text(attribute(el, @"AXRole")) isEqualToString:@"AXScrollArea"]) {
      CGRect area, content;
      id bar = attribute(el, @"AXVerticalScrollBar"), kid = [attribute(el, @"AXChildren") firstObject];
      if (bar && kid && frameOf(el, &area) && frameOf((__bridge AXUIElementRef)kid, &content) && content.size.height > area.size.height + 1) {
        id v = attribute((__bridge AXUIElementRef)bar, @"AXValue");
        double next = MAX(0, MIN(1, ([v isKindOfClass:[NSNumber class]] ? [v doubleValue] : 0) + dy / (content.size.height - area.size.height)));
        if (AXUIElementSetAttributeValue((__bridge AXUIElementRef)bar, kAXValueAttribute, (__bridge CFTypeRef)@(next)) == kAXErrorSuccess) return @{ @"ok": @YES };
      }
      NSString *action = dy > 0 ? @"AXScrollDownByPage" : @"AXScrollUpByPage";
      if (hasAction(el, action) && frameOf(el, &area)) {
        int pages = MAX(1, (int)lround(fabs(dy) / MAX(200, area.size.height)));
        for (int i = 0; i < pages; i++) AXUIElementPerformAction(el, (__bridge CFStringRef)action);
        return @{ @"ok": @YES };
      }
    }
    at = attribute(el, @"AXParent");
  }
  return @{ @"error": @"front" };
}

static id opWarp(NSDictionary *a) {
  CGWarpMouseCursorPosition(CGPointMake([a[@"x"] doubleValue], [a[@"y"] doubleValue]));
  CGAssociateMouseAndMouseCursorPosition(true);
  return @{ @"ok": @YES };
}

static id opWindowId(NSDictionary *a) {
  CGRect want = CGRectMake([a[@"x"] doubleValue], [a[@"y"] doubleValue], [a[@"w"] doubleValue], [a[@"h"] doubleValue]);
  double best = INFINITY; NSNumber *found = nil;
  for (NSDictionary *w in (NSArray *)CFBridgingRelease(CGWindowListCopyWindowInfo(kCGWindowListOptionAll | kCGWindowListExcludeDesktopElements, kCGNullWindowID))) {
    CGRect r;
    if ([w[(id)kCGWindowOwnerPID] intValue] != [a[@"pid"] intValue] || [w[(id)kCGWindowLayer] intValue] != 0 || !CGRectMakeWithDictionaryRepresentation((CFDictionaryRef)w[(id)kCGWindowBounds], &r)) continue;
    double d = fabs(r.origin.x - want.origin.x) + fabs(r.origin.y - want.origin.y) + fabs(r.size.width - want.size.width) + fabs(r.size.height - want.size.height);
    if (d < best) { best = d; found = w[(id)kCGWindowNumber]; }
  }
  return found && best < 40 ? @{ @"id": found } : @{ @"error": @"none" };
}

static id opHandler(NSDictionary *a) {
  NSURL *url = [NSURL URLWithString:text(a[@"url"])];
  NSURL *app = url ? [NSWorkspace.sharedWorkspace URLForApplicationToOpenURL:url] : nil;
  return @{ @"bundleId": (app ? [NSBundle bundleWithURL:app].bundleIdentifier : nil) ?: @"" };
}

static NSString *plainTitle(NSString *s) { return [[[s lowercaseString] stringByReplacingOccurrencesOfString:@"…" withString:@""] stringByReplacingOccurrencesOfString:@"..." withString:@""]; }
static id opMenu(NSDictionary *a) {
  id app = CFBridgingRelease(AXUIElementCreateApplication([a[@"pid"] intValue]));
  id at = attribute((__bridge AXUIElementRef)app, @"AXMenuBar");
  NSArray *path = [a[@"path"] isKindOfClass:[NSArray class]] ? a[@"path"] : @[];
  if (!at || !path.count) return @{ @"error": @"This app has no such menu." };
  for (NSString *want in path) {
    NSArray *kids = attribute((__bridge AXUIElementRef)at, @"AXChildren") ?: @[];
    if (kids.count == 1 && [text(attribute((__bridge AXUIElementRef)kids[0], @"AXRole")) isEqualToString:@"AXMenu"]) kids = attribute((__bridge AXUIElementRef)kids[0], @"AXChildren") ?: @[];
    id next = nil; NSMutableArray *names = [NSMutableArray array];
    for (id k in kids) { NSString *t = text(attribute((__bridge AXUIElementRef)k, @"AXTitle")); if (t.length) [names addObject:t]; if ([plainTitle(t) isEqualToString:plainTitle(text(want))]) { next = k; break; } }
    if (!next) return @{ @"error": [NSString stringWithFormat:@"No menu item “%@”. Here there is: %@", want, [names componentsJoinedByString:@", "]] };
    at = next;
  }
  AXError e = AXUIElementPerformAction((__bridge AXUIElementRef)at, kAXPressAction);
  return e == kAXErrorSuccess || e == kAXErrorCannotComplete ? @{ @"ok": @YES } : @{ @"error": @"That menu item is switched off right now." };
}

static id opActivate(NSDictionary *a) {
  NSRunningApplication *r = [NSRunningApplication runningApplicationWithProcessIdentifier:[a[@"pid"] intValue]];
  if (!r) return @{ @"error": @"That app is not running." };
  if (r.isHidden) [r unhide];
  return @{ @"ok": @([r activateWithOptions:NSApplicationActivateAllWindows]) };
}

#pragma mark right click anywhere

static std::atomic<int> gRightSeq{0};
static std::atomic<double> gRightX{0}, gRightY{0};
static CFMachPortRef gRightTap = NULL;
static CGEventRef onRight(CGEventTapProxy proxy, CGEventType type, CGEventRef e, void *info) {
  static bool swallowing = false;
  if (type == kCGEventTapDisabledByTimeout || type == kCGEventTapDisabledByUserInput) { swallowing = false; if (gRightTap) CGEventTapEnable(gRightTap, true); return e; }
  if (CGEventGetIntegerValueField(e, kCGEventSourceUserData) == kBrokTag) return e;
  if (type == kCGEventRightMouseDown) {
    CGEventFlags held = CGEventGetFlags(e) & (kCGEventFlagMaskCommand | kCGEventFlagMaskShift | kCGEventFlagMaskControl | kCGEventFlagMaskAlternate);
    swallowing = held == kCGEventFlagMaskCommand && !NSRunningApplication.currentApplication.active;
    if (!swallowing) return e;
    CGPoint at = CGEventGetLocation(e); gRightX = at.x; gRightY = at.y; gRightSeq++;
    return NULL;
  }
  if (!swallowing) return e;
  if (type == kCGEventRightMouseUp) swallowing = false;
  return NULL;
}

static id opRightTap(NSDictionary *a) {
  bool on = [a[@"on"] boolValue];
  if (gRightTap) { CGEventTapEnable(gRightTap, on); return @{ @"ok": @YES }; }
  if (!on) return @{ @"ok": @YES };
  CGEventMask mask = CGEventMaskBit(kCGEventRightMouseDown) | CGEventMaskBit(kCGEventRightMouseUp) | CGEventMaskBit(kCGEventRightMouseDragged);
  gRightTap = CGEventTapCreate(kCGSessionEventTap, kCGHeadInsertEventTap, kCGEventTapOptionDefault, mask, onRight, NULL);
  if (!gRightTap) return @{ @"ok": @NO };
  NSThread *t = [[NSThread alloc] initWithBlock:^{
    CFRunLoopSourceRef src = CFMachPortCreateRunLoopSource(NULL, gRightTap, 0);
    CFRunLoopAddSource(CFRunLoopGetCurrent(), src, kCFRunLoopCommonModes);
    CFRelease(src);
    CGEventTapEnable(gRightTap, true);
    CFRunLoopRun();
  }];
  t.name = @"brok.rightclick"; t.qualityOfService = NSQualityOfServiceUserInteractive;
  [t start];
  return @{ @"ok": @YES };
}
static id opRightHit(NSDictionary *a) { return @{ @"seq": @(gRightSeq.load()), @"x": @(gRightX.load()), @"y": @(gRightY.load()) }; }

static id opSelection(NSDictionary *a) {
  id app = CFBridgingRelease(AXUIElementCreateApplication([a[@"pid"] intValue]));
  id f = attribute((__bridge AXUIElementRef)app, @"AXFocusedUIElement");
  if (!f) return @{ @"known": @NO };
  AXUIElementRef el = (__bridge AXUIElementRef)f;
  NSString *role = text(attribute(el, @"AXRole"));
  Boolean value = false, picked = false;
  AXUIElementIsAttributeSettable(el, kAXValueAttribute, &value);
  AXUIElementIsAttributeSettable(el, kAXSelectedTextAttribute, &picked);
  bool field = [@[ @"AXTextArea", @"AXTextField", @"AXComboBox", @"AXSearchField" ] containsObject:role];
  NSMutableDictionary *out = [@{ @"known": @YES, @"role": role, @"secure": @([text(attribute(el, @"AXSubrole")) isEqualToString:@"AXSecureTextField"] || IsSecureEventInputEnabled()), @"editable": @(field && (value || picked)) } mutableCopy];
  if ([out[@"secure"] boolValue]) return out;
  NSString *sel = text(attribute(el, @"AXSelectedText"));
  if (sel.length) out[@"text"] = sel.length > 12000 ? [sel substringToIndex:[sel rangeOfComposedCharacterSequenceAtIndex:12000].location] : sel;
  id range = attribute(el, @"AXSelectedTextRange");
  CFTypeRef box = NULL; CGRect r;
  if (sel.length && range && AXUIElementCopyParameterizedAttributeValue(el, kAXBoundsForRangeParameterizedAttribute, (__bridge CFTypeRef)range, &box) == kAXErrorSuccess && box) {
    if (CFGetTypeID(box) == AXValueGetTypeID() && AXValueGetValue((AXValueRef)box, kAXValueTypeCGRect, &r) && r.size.width > 2 && r.size.height > 2) out[@"box"] = @{ @"x": @(r.origin.x), @"y": @(r.origin.y), @"w": @(r.size.width), @"h": @(r.size.height) };
  }
  if (box) CFRelease(box);
  return out;
}

#pragma mark noticing the user

static id opWatch(NSDictionary *a) {
  if (gMonitor) { [NSEvent removeMonitor:gMonitor]; gMonitor = nil; }
  gClicks = 0; gKeys = 0; gEscapes = 0;
  if (![a[@"on"] boolValue]) return @{ @"ok": @YES };
  NSEventMask mask = NSEventMaskLeftMouseDown | NSEventMaskRightMouseDown | NSEventMaskOtherMouseDown | NSEventMaskKeyDown | NSEventMaskFlagsChanged | NSEventMaskScrollWheel | NSEventMaskLeftMouseDragged | NSEventMaskRightMouseDragged | NSEventMaskMouseMoved;
  gMonitor = [NSEvent addGlobalMonitorForEventsMatchingMask:mask handler:^(NSEvent *e) {
    CGEventRef c = e.CGEvent;
    if (c && CGEventGetIntegerValueField(c, kCGEventSourceUserData) == kBrokTag) return;
    double now = CFAbsoluteTimeGetCurrent();
    gLastMove = now;
    if (e.type == NSEventTypeMouseMoved) return;
    gLastUser = now;
    if (e.type == NSEventTypeScrollWheel) {
      CGPoint at = c ? CGEventGetLocation(c) : CGPointZero; gScrollAtX = at.x; gScrollAtY = at.y;
      if (e.hasPreciseScrollingDeltas) { gScrollX = gScrollX.load() + e.scrollingDeltaX; gScrollY = gScrollY.load() + e.scrollingDeltaY; }
      else gRoughScrolls++;
      return;
    }
    if (e.type == NSEventTypeFlagsChanged || e.type == NSEventTypeLeftMouseDragged || e.type == NSEventTypeRightMouseDragged) return;
    if (e.type != NSEventTypeKeyDown) { CGPoint at = c ? CGEventGetLocation(c) : CGPointZero; gClickX = at.x; gClickY = at.y; gClickSeq++; gClicks++; }
    else if (e.keyCode == 53) { static double lastEsc = 0; double t = CFAbsoluteTimeGetCurrent(); if (t - lastEsc < 0.7) gEscapes++; else gKeys++; lastEsc = t; }
    else gKeys++;
  }];
  return @{ @"ok": @(gMonitor != nil) };
}

static id opScrolled(NSDictionary *a) {
  NSDictionary *out = @{ @"dx": @(gScrollX.load()), @"dy": @(gScrollY.load()), @"rough": @(gRoughScrolls.load()), @"x": @(gScrollAtX.load()), @"y": @(gScrollAtY.load()) };
  gScrollX = 0; gScrollY = 0; gRoughScrolls = 0;
  return out;
}

static id opTouched(NSDictionary *a) {
  double last = gLastUser.load(), idle = last ? (CFAbsoluteTimeGetCurrent() - last) * 1000 : 1e9, moved = gLastMove.load(), still = moved ? (CFAbsoluteTimeGetCurrent() - moved) * 1000 : 1e9;
  NSDictionary *out = @{ @"stillMs": @((long long)still), @"clicks": @(gClicks.load()), @"keys": @(gKeys.load()), @"escapes": @(gEscapes.load()), @"idleMs": @((long long)idle), @"click": @{ @"seq": @(gClickSeq.load()), @"x": @(gClickX.load()), @"y": @(gClickY.load()) } };
  if ([a[@"reset"] boolValue]) { gClicks = 0; gKeys = 0; gEscapes = 0; }
  return out;
}

id handsOp(NSString *op, NSDictionary *args) {
  static NSDictionary *ops = @{
    @"rightTap": [NSValue valueWithPointer:(void *)opRightTap], @"rightHit": [NSValue valueWithPointer:(void *)opRightHit], @"selection": [NSValue valueWithPointer:(void *)opSelection],
    @"release": [NSValue valueWithPointer:(void *)opRelease], @"onScreen": [NSValue valueWithPointer:(void *)opOnScreen],
    @"tree": [NSValue valueWithPointer:(void *)opTree], @"running": [NSValue valueWithPointer:(void *)opRunning], @"press": [NSValue valueWithPointer:(void *)opPress],
    @"focusField": [NSValue valueWithPointer:(void *)opFocusField], @"where": [NSValue valueWithPointer:(void *)opWhere], @"focused": [NSValue valueWithPointer:(void *)opFocused],
    @"at": [NSValue valueWithPointer:(void *)opAt], @"click": [NSValue valueWithPointer:(void *)opClick], @"barClick": [NSValue valueWithPointer:(void *)opBarClick], @"drag": [NSValue valueWithPointer:(void *)opDrag],
    @"scroll": [NSValue valueWithPointer:(void *)opScroll], @"type": [NSValue valueWithPointer:(void *)opType], @"key": [NSValue valueWithPointer:(void *)opKey], @"typeInto": [NSValue valueWithPointer:(void *)opTypeInto], @"scrollIn": [NSValue valueWithPointer:(void *)opScrollIn], @"warp": [NSValue valueWithPointer:(void *)opWarp], @"handler": [NSValue valueWithPointer:(void *)opHandler], @"windowId": [NSValue valueWithPointer:(void *)opWindowId],
    @"menu": [NSValue valueWithPointer:(void *)opMenu], @"activate": [NSValue valueWithPointer:(void *)opActivate], @"watch": [NSValue valueWithPointer:(void *)opWatch], @"touched": [NSValue valueWithPointer:(void *)opTouched], @"scrolled": [NSValue valueWithPointer:(void *)opScrolled],
  };
  static NSSet *quick = [NSSet setWithArray:@[ @"rightTap", @"rightHit", @"watch", @"touched", @"scrolled", @"running", @"onScreen" ]];
  NSValue *f = ops[op];
  std::unique_lock<std::mutex> hold(gLock, std::defer_lock);
  if (f && ![quick containsObject:op]) hold.lock();
  return f ? ((id (*)(NSDictionary *))f.pointerValue)(args) : nil;
}
