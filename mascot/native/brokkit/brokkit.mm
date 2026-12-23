#import <Foundation/Foundation.h>
#import <EventKit/EventKit.h>
#import <Contacts/Contacts.h>
#import <AppKit/AppKit.h>
#import <ApplicationServices/ApplicationServices.h>
#import <Vision/Vision.h>
#import <CoreAudio/CoreAudio.h>
#include <node_api.h>
#include <string>
#include <vector>
#import "hands.h"
#import "sound.h"

static EKEventStore *gStore = nil;
static BOOL gStoreReady = NO;

static BOOL granted(EKEntityType t) {
  NSInteger s = [EKEventStore authorizationStatusForEntityType:t];
  return s == 3;
}

static EKEventStore *store() {
  BOOL ready = granted(EKEntityTypeEvent) || granted(EKEntityTypeReminder);
  if (!gStore || (ready && !gStoreReady)) { gStore = [EKEventStore new]; gStoreReady = ready; }
  return gStore;
}

static NSString *statusName(NSInteger s, BOOL contacts) {
  switch (s) {
    case 0: return @"notDetermined";
    case 1: return @"restricted";
    case 2: return @"denied";
    case 3: return @"granted";
    case 4: return contacts ? @"granted" : @"writeOnly";
    default: return @"unknown";
  }
}

static NSNumber *ms(NSDate *d) { return d ? @((long long)(d.timeIntervalSince1970 * 1000)) : (NSNumber *)[NSNull null]; }
static NSDate *dateOf(id v) { return [v isKindOfClass:[NSNumber class]] ? [NSDate dateWithTimeIntervalSince1970:[v doubleValue] / 1000.0] : nil; }
static NSString *str(id v) { return [v isKindOfClass:[NSString class]] ? v : nil; }
static NSString *clip(NSString *s, NSUInteger n) { if (!s) return @""; return s.length > n ? [[s substringToIndex:[s rangeOfComposedCharacterSequenceAtIndex:n].location] stringByAppendingString:@"…"] : s; }

static NSArray<EKCalendar *> *calendarsNamed(EKEntityType t, NSString *name) {
  if (!name.length) return nil;
  NSMutableArray *out = [NSMutableArray array];
  for (EKCalendar *c in [store() calendarsForEntityType:t]) if ([c.title caseInsensitiveCompare:name] == NSOrderedSame) [out addObject:c];
  return out;
}

static EKCalendar *writableCalendar(EKEntityType t, NSString *name) {
  for (EKCalendar *c in calendarsNamed(t, name) ?: @[]) if (c.allowsContentModifications) return c;
  return t == EKEntityTypeEvent ? store().defaultCalendarForNewEvents : store().defaultCalendarForNewReminders;
}

static id opAccess(NSDictionary *a) {
  NSString *k = str(a[@"kind"]);
  if ([k isEqualToString:@"contacts"]) return @{ @"status": statusName([CNContactStore authorizationStatusForEntityType:CNEntityTypeContacts], YES) };
  EKEntityType t = [k isEqualToString:@"reminders"] ? EKEntityTypeReminder : EKEntityTypeEvent;
  return @{ @"status": statusName([EKEventStore authorizationStatusForEntityType:t], NO) };
}

static id opRequest(NSDictionary *a) {
  NSString *k = str(a[@"kind"]);
  if ([k isEqualToString:@"contacts"]) { [[CNContactStore new] requestAccessForEntityType:CNEntityTypeContacts completionHandler:^(BOOL g, NSError *e) {}]; return @{ @"ok": @YES }; }
  BOOL rem = [k isEqualToString:@"reminders"];
  if (@available(macOS 14.0, *)) {
    if (rem) [store() requestFullAccessToRemindersWithCompletion:^(BOOL g, NSError *e) {}];
    else [store() requestFullAccessToEventsWithCompletion:^(BOOL g, NSError *e) {}];
  } else {
    [store() requestAccessToEntityType:rem ? EKEntityTypeReminder : EKEntityTypeEvent completion:^(BOOL g, NSError *e) {}];
  }
  return @{ @"ok": @YES };
}

static id opCalendars(NSDictionary *a) {
  EKEntityType t = [str(a[@"kind"]) isEqualToString:@"reminders"] ? EKEntityTypeReminder : EKEntityTypeEvent;
  NSMutableArray *out = [NSMutableArray array];
  for (EKCalendar *c in [store() calendarsForEntityType:t])
    [out addObject:@{ @"title": c.title ?: @"", @"account": c.source.title ?: @"", @"writable": @(c.allowsContentModifications) }];
  return out;
}

static id opEvents(NSDictionary *a) {
  NSDate *from = dateOf(a[@"from"]) ?: [NSDate date];
  NSDate *to = dateOf(a[@"to"]) ?: [from dateByAddingTimeInterval:86400];
  NSArray *cals = calendarsNamed(EKEntityTypeEvent, str(a[@"calendar"]));
  if (cals && !cals.count) return @{ @"error": @"No calendar with that name." };
  NSPredicate *p = [store() predicateForEventsWithStartDate:from endDate:to calendars:cals];
  NSArray *evs = [[store() eventsMatchingPredicate:p] sortedArrayUsingSelector:@selector(compareStartDateWithEvent:)];
  NSString *q = str(a[@"query"]).lowercaseString;
  NSMutableArray *out = [NSMutableArray array];
  for (EKEvent *e in evs) {
    if (q.length && ![[NSString stringWithFormat:@"%@ %@ %@", e.title ?: @"", e.location ?: @"", e.notes ?: @""].lowercaseString containsString:q]) continue;
    NSMutableArray *who = [NSMutableArray array];
    for (EKParticipant *pp in e.attendees ?: @[]) if (pp.name.length) [who addObject:pp.name];
    [out addObject:@{ @"id": e.eventIdentifier ?: @"", @"title": e.title ?: @"", @"start": ms(e.startDate), @"end": ms(e.endDate), @"allDay": @(e.allDay),
      @"calendar": e.calendar.title ?: @"", @"location": e.location ?: @"", @"notes": clip(e.notes, 300), @"url": e.URL.absoluteString ?: @"",
      @"repeats": @(e.hasRecurrenceRules), @"attendees": who }];
    if (out.count >= 300) break;
  }
  return out;
}

static id opAddEvent(NSDictionary *a) {
  NSDate *start = dateOf(a[@"start"]);
  if (!str(a[@"title"]).length || !start) return @{ @"error": @"A title and a start time are needed." };
  EKEvent *e = [EKEvent eventWithEventStore:store()];
  e.title = a[@"title"];
  e.allDay = [a[@"allDay"] boolValue];
  e.startDate = start;
  e.endDate = dateOf(a[@"end"]) ?: [start dateByAddingTimeInterval:e.allDay ? 86400 : 3600];
  if (str(a[@"location"]).length) e.location = a[@"location"];
  if (str(a[@"notes"]).length) e.notes = a[@"notes"];
  e.calendar = writableCalendar(EKEntityTypeEvent, str(a[@"calendar"]));
  if (!e.calendar) return @{ @"error": @"No calendar to add events to." };
  if ([a[@"alertMinutes"] isKindOfClass:[NSNumber class]]) [e addAlarm:[EKAlarm alarmWithRelativeOffset:-60.0 * [a[@"alertMinutes"] doubleValue]]];
  NSError *err = nil;
  if (![store() saveEvent:e span:EKSpanThisEvent commit:YES error:&err]) return @{ @"error": err.localizedDescription ?: @"Could not save the event." };
  return @{ @"id": e.eventIdentifier ?: @"", @"calendar": e.calendar.title ?: @"" };
}

static NSArray *fetchReminders(NSPredicate *p) {
  __block NSArray *out = @[];
  dispatch_semaphore_t sem = dispatch_semaphore_create(0);
  [store() fetchRemindersMatchingPredicate:p completion:^(NSArray<EKReminder *> *r) { out = r ?: @[]; dispatch_semaphore_signal(sem); }];
  dispatch_semaphore_wait(sem, dispatch_time(DISPATCH_TIME_NOW, 20 * NSEC_PER_SEC));
  return out;
}

static NSDictionary *reminderJSON(EKReminder *r) {
  NSDateComponents *c = r.dueDateComponents;
  NSDate *due = c ? [[NSCalendar currentCalendar] dateFromComponents:c] : nil;
  BOOL timed = c && c.hour != NSDateComponentUndefined;
  return @{ @"id": r.calendarItemIdentifier ?: @"", @"title": r.title ?: @"", @"list": r.calendar.title ?: @"", @"due": ms(due), @"dueHasTime": @(timed),
    @"completed": @(r.completed), @"completedAt": ms(r.completionDate), @"priority": @(r.priority), @"notes": clip(r.notes, 300) };
}

static id opReminders(NSDictionary *a) {
  NSArray *cals = calendarsNamed(EKEntityTypeReminder, str(a[@"list"]));
  if (cals && !cals.count) return @{ @"error": @"No reminders list with that name." };
  BOOL done = [a[@"includeCompleted"] boolValue];
  NSPredicate *p = done ? [store() predicateForCompletedRemindersWithCompletionDateStarting:[NSDate dateWithTimeIntervalSinceNow:-14 * 86400] ending:nil calendars:cals]
                        : [store() predicateForIncompleteRemindersWithDueDateStarting:nil ending:nil calendars:cals];
  NSMutableArray *rows = [NSMutableArray array];
  NSString *q = str(a[@"query"]).lowercaseString;
  for (EKReminder *r in fetchReminders(p)) {
    if (q.length && ![[NSString stringWithFormat:@"%@ %@", r.title ?: @"", r.notes ?: @""].lowercaseString containsString:q]) continue;
    [rows addObject:reminderJSON(r)];
  }
  if (done) {
    NSPredicate *open = [store() predicateForIncompleteRemindersWithDueDateStarting:nil ending:nil calendars:cals];
    for (EKReminder *r in fetchReminders(open)) {
      if (q.length && ![[NSString stringWithFormat:@"%@ %@", r.title ?: @"", r.notes ?: @""].lowercaseString containsString:q]) continue;
      [rows addObject:reminderJSON(r)];
    }
  }
  [rows sortUsingComparator:^NSComparisonResult(NSDictionary *x, NSDictionary *y) {
    BOOL nx = x[@"due"] == [NSNull null], ny = y[@"due"] == [NSNull null];
    if (nx != ny) return nx ? NSOrderedDescending : NSOrderedAscending;
    if (nx) return [x[@"title"] compare:y[@"title"]];
    return [x[@"due"] compare:y[@"due"]];
  }];
  return rows.count > 300 ? [rows subarrayWithRange:NSMakeRange(0, 300)] : rows;
}

static id opAddReminder(NSDictionary *a) {
  if (!str(a[@"title"]).length) return @{ @"error": @"A title is needed." };
  EKReminder *r = [EKReminder reminderWithEventStore:store()];
  r.title = a[@"title"];
  if (str(a[@"notes"]).length) r.notes = a[@"notes"];
  if ([a[@"priority"] isKindOfClass:[NSNumber class]]) r.priority = [a[@"priority"] integerValue];
  r.calendar = writableCalendar(EKEntityTypeReminder, str(a[@"list"]));
  if (!r.calendar) return @{ @"error": @"No reminders list to add to." };
  NSDate *due = dateOf(a[@"due"]);
  if (due) {
    BOOL timed = ![a[@"dueHasTime"] isKindOfClass:[NSNumber class]] || [a[@"dueHasTime"] boolValue];
    NSCalendarUnit u = NSCalendarUnitYear | NSCalendarUnitMonth | NSCalendarUnitDay | (timed ? NSCalendarUnitHour | NSCalendarUnitMinute : 0);
    NSDateComponents *c = [[NSCalendar currentCalendar] components:u fromDate:due];
    c.timeZone = timed ? [NSTimeZone localTimeZone] : nil;
    r.dueDateComponents = c;
    if (timed) [r addAlarm:[EKAlarm alarmWithAbsoluteDate:due]];
  }
  NSError *err = nil;
  if (![store() saveReminder:r commit:YES error:&err]) return @{ @"error": err.localizedDescription ?: @"Could not save the reminder." };
  return reminderJSON(r);
}

static id opCompleteReminder(NSDictionary *a) {
  EKCalendarItem *it = str(a[@"id"]).length ? [store() calendarItemWithIdentifier:a[@"id"]] : nil;
  if (![it isKindOfClass:[EKReminder class]]) return @{ @"error": @"No reminder with that id." };
  EKReminder *r = (EKReminder *)it;
  r.completed = a[@"completed"] ? [a[@"completed"] boolValue] : YES;
  NSError *err = nil;
  if (![store() saveReminder:r commit:YES error:&err]) return @{ @"error": err.localizedDescription ?: @"Could not update the reminder." };
  return reminderJSON(r);
}

static id opContacts(NSDictionary *a) {
  NSString *q = [str(a[@"query"]) stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceCharacterSet];
  if (!q.length) return @{ @"error": @"Say who to look for." };
  CNContactStore *cs = [CNContactStore new];
  NSArray *keys = @[ [CNContactFormatter descriptorForRequiredKeysForStyle:CNContactFormatterStyleFullName], CNContactOrganizationNameKey, CNContactJobTitleKey,
    CNContactPhoneNumbersKey, CNContactEmailAddressesKey, CNContactBirthdayKey, CNContactNicknameKey, CNContactPostalAddressesKey ];
  NSPredicate *p;
  NSString *digits = [[q componentsSeparatedByCharactersInSet:[NSCharacterSet decimalDigitCharacterSet].invertedSet] componentsJoinedByString:@""];
  if ([q containsString:@"@"]) p = [CNContact predicateForContactsMatchingEmailAddress:q];
  else if (digits.length >= 5 && digits.length * 2 >= q.length) p = [CNContact predicateForContactsMatchingPhoneNumber:[CNPhoneNumber phoneNumberWithStringValue:q]];
  else p = [CNContact predicateForContactsMatchingName:q];
  NSError *err = nil;
  NSArray *found = [cs unifiedContactsMatchingPredicate:p keysToFetch:keys error:&err];
  if (err) return @{ @"error": err.localizedDescription ?: @"Could not search contacts." };
  NSMutableArray *out = [NSMutableArray array];
  for (CNContact *c in found) {
    NSMutableArray *phones = [NSMutableArray array], *emails = [NSMutableArray array], *addrs = [NSMutableArray array];
    for (CNLabeledValue *v in c.phoneNumbers) [phones addObject:@{ @"label": [CNLabeledValue localizedStringForLabel:v.label ?: @""] ?: @"", @"value": ((CNPhoneNumber *)v.value).stringValue ?: @"" }];
    for (CNLabeledValue *v in c.emailAddresses) [emails addObject:@{ @"label": [CNLabeledValue localizedStringForLabel:v.label ?: @""] ?: @"", @"value": v.value ?: @"" }];
    for (CNLabeledValue *v in c.postalAddresses) [addrs addObject:[[CNPostalAddressFormatter stringFromPostalAddress:v.value style:CNPostalAddressFormatterStyleMailingAddress] stringByReplacingOccurrencesOfString:@"\n" withString:@", "] ?: @""];
    NSDateComponents *b = c.birthday;
    NSString *bday = b ? (b.year != NSDateComponentUndefined ? [NSString stringWithFormat:@"%04ld-%02ld-%02ld", (long)b.year, (long)b.month, (long)b.day] : [NSString stringWithFormat:@"--%02ld-%02ld", (long)b.month, (long)b.day]) : @"";
    [out addObject:@{ @"name": [CNContactFormatter stringFromContact:c style:CNContactFormatterStyleFullName] ?: c.organizationName ?: @"", @"nickname": c.nickname ?: @"",
      @"organisation": c.organizationName ?: @"", @"jobTitle": c.jobTitle ?: @"", @"phones": phones, @"emails": emails, @"addresses": addrs, @"birthday": bday }];
    if (out.count >= 25) break;
  }
  return out;
}


static NSString *axString(AXUIElementRef el, CFStringRef attr) {
  CFTypeRef v = NULL;
  if (AXUIElementCopyAttributeValue(el, attr, &v) != kAXErrorSuccess || !v) return nil;
  NSString *out = CFGetTypeID(v) == CFStringGetTypeID() ? [(__bridge NSString *)v copy] : nil;
  CFRelease(v);
  return out;
}

static AXUIElementRef axElement(AXUIElementRef el, CFStringRef attr) {
  CFTypeRef v = NULL;
  if (AXUIElementCopyAttributeValue(el, attr, &v) != kAXErrorSuccess || !v) return NULL;
  if (CFGetTypeID(v) != AXUIElementGetTypeID()) { CFRelease(v); return NULL; }
  return (AXUIElementRef)v;
}

static id opFront(NSDictionary *a) {
  NSRunningApplication *f = NSWorkspace.sharedWorkspace.frontmostApplication;
  if (!f) return @{};
  return @{ @"name": f.localizedName ?: @"", @"bundleId": f.bundleIdentifier ?: @"", @"pid": @(f.processIdentifier) };
}

static NSString *focusedTitle(pid_t pid) {
  id app = CFBridgingRelease(AXUIElementCreateApplication(pid));
  AXUIElementSetMessagingTimeout((__bridge AXUIElementRef)app, 0.3);
  CFTypeRef w = NULL;
  if (AXUIElementCopyAttributeValue((__bridge AXUIElementRef)app, kAXFocusedWindowAttribute, &w) != kAXErrorSuccess || !w) return nil;
  NSString *t = axString((AXUIElementRef)w, kAXTitleAttribute);
  CFRelease(w);
  return t;
}

static UInt32 audioFlag(AudioObjectID who, AudioObjectPropertySelector what) {
  AudioObjectPropertyAddress at = { what, kAudioObjectPropertyScopeGlobal, kAudioObjectPropertyElementMain };
  UInt32 v = 0, size = sizeof(v);
  return AudioObjectGetPropertyData(who, &at, 0, NULL, &size, &v) == noErr ? v : 0;
}

static id opMicApps(NSDictionary *a) {
  NSMutableArray *out = [NSMutableArray array];
  if (@available(macOS 14.2, *)) {
    AudioObjectPropertyAddress at = { kAudioHardwarePropertyProcessObjectList, kAudioObjectPropertyScopeGlobal, kAudioObjectPropertyElementMain };
    UInt32 size = 0;
    if (AudioObjectGetPropertyDataSize(kAudioObjectSystemObject, &at, 0, NULL, &size) != noErr || !size) return @{ @"apps": out };
    std::vector<AudioObjectID> all(size / sizeof(AudioObjectID));
    if (AudioObjectGetPropertyData(kAudioObjectSystemObject, &at, 0, NULL, &size, all.data()) != noErr) return @{ @"apps": out };
    all.resize(size / sizeof(AudioObjectID));
    for (AudioObjectID one : all) {
      if (!audioFlag(one, kAudioProcessPropertyIsRunningInput)) continue;
      AudioObjectPropertyAddress name = { kAudioProcessPropertyBundleID, kAudioObjectPropertyScopeGlobal, kAudioObjectPropertyElementMain };
      CFStringRef raw = NULL;
      UInt32 len = sizeof(raw);
      if (AudioObjectGetPropertyData(one, &name, 0, NULL, &len, &raw) != noErr) raw = NULL;
      NSString *bundle = raw ? CFBridgingRelease(raw) : @"";
      [out addObject:@{ @"pid": @((int)audioFlag(one, kAudioProcessPropertyPID)), @"bundleId": bundle }];
    }
  }
  return @{ @"apps": out };
}

static id opScreens(NSDictionary *a) {
  NSRunningApplication *f = NSWorkspace.sharedWorkspace.frontmostApplication;
  NSMutableDictionary *front = [NSMutableDictionary dictionary];
  if (f) {
    front[@"app"] = f.localizedName ?: @""; front[@"bundleId"] = f.bundleIdentifier ?: @""; front[@"pid"] = @(f.processIdentifier);
    NSString *t = focusedTitle(f.processIdentifier);
    if (t.length) front[@"title"] = t.length > 300 ? [t substringToIndex:300] : t;
  }
  NSArray *wins = CFBridgingRelease(CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements, kCGNullWindowID));
  NSMutableArray *screens = [NSMutableArray array];
  int n = 0;
  for (NSScreen *sc in NSScreen.screens) {
    CGDirectDisplayID did = [sc.deviceDescription[@"NSScreenNumber"] unsignedIntValue];
    CGRect db = CGDisplayBounds(did);
    NSMutableDictionary *row = [@{ @"display": @(n++), @"id": @(did), @"w": @(db.size.width), @"h": @(db.size.height), @"main": @(CGDisplayIsMain(did) != 0), @"builtIn": @(CGDisplayIsBuiltin(did) != 0), @"name": sc.localizedName ?: @"" } mutableCopy];
    NSMutableArray *seen = [NSMutableArray array];
    double covered = 0, total = db.size.width * db.size.height;
    for (NSDictionary *w in wins) {
      CGRect r;
      if ([w[(id)kCGWindowLayer] intValue] != 0 || ![w[(id)kCGWindowAlpha] doubleValue]) continue;
      if ([w[(id)kCGWindowOwnerPID] intValue] == getpid()) continue;
      if (!CGRectMakeWithDictionaryRepresentation((CFDictionaryRef)w[(id)kCGWindowBounds], &r)) continue;
      CGRect hit = CGRectIntersection(r, db);
      if (CGRectIsNull(hit) || hit.size.width < 200 || hit.size.height < 150) continue;
      double share = hit.size.width * hit.size.height / total;
      NSString *t = w[(id)kCGWindowName] ?: @"";
      [seen addObject:@{ @"app": w[(id)kCGWindowOwnerName] ?: @"", @"pid": w[(id)kCGWindowOwnerPID] ?: @0, @"title": t.length > 300 ? [t substringToIndex:300] : t, @"share": @(round(share * 100) / 100), @"front": @(f && [w[(id)kCGWindowOwnerPID] intValue] == f.processIdentifier) }];
      covered += share;
      if (seen.count >= 3 || covered > 0.95) break;
    }
    row[@"windows"] = seen;
    [screens addObject:row];
  }
  return @{ @"front": front, @"screens": screens, @"locked": @([[(NSDictionary *)CFBridgingRelease(CGSessionCopyCurrentDictionary()) objectForKey:@"CGSSessionScreenIsLocked"] boolValue]) };
}

static void collectText(AXUIElementRef el, NSMutableArray *parts, NSUInteger *total, NSUInteger max, int depth, NSUInteger *nodes) {
  if (!el || depth > 80 || *total >= max || ++*nodes > 6000) return;
  NSString *role = axString(el, kAXRoleAttribute) ?: @"";
  if ([role isEqualToString:@"AXStaticText"] || [role isEqualToString:@"AXTextArea"] || [role isEqualToString:@"AXTextField"] || [role isEqualToString:@"AXHeading"] || [role isEqualToString:@"AXLink"]) {
    NSString *v = axString(el, kAXValueAttribute);
    if (!v.length && ![role isEqualToString:@"AXStaticText"]) v = axString(el, kAXTitleAttribute) ?: axString(el, kAXDescriptionAttribute);
    if (v.length) {
      if ([role isEqualToString:@"AXTextArea"] && v.length > 40000) v = [v substringFromIndex:v.length - 40000];
      NSString *last = parts.lastObject;
      if (![last isEqualToString:v]) { [parts addObject:v]; *total += v.length + 1; }
      if ([role isEqualToString:@"AXStaticText"] || [role isEqualToString:@"AXTextArea"]) return;
    }
  }
  CFTypeRef kids = NULL;
  if (AXUIElementCopyAttributeValue(el, kAXChildrenAttribute, &kids) != kAXErrorSuccess || !kids) return;
  if (CFGetTypeID(kids) == CFArrayGetTypeID()) {
    CFArrayRef arr = (CFArrayRef)kids;
    for (CFIndex i = 0; i < CFArrayGetCount(arr) && *total < max; i++) collectText((AXUIElementRef)CFArrayGetValueAtIndex(arr, i), parts, total, max, depth + 1, nodes);
  }
  CFRelease(kids);
}

static id opFocus(NSDictionary *a) {
  pid_t pid = (pid_t)[a[@"pid"] intValue];
  if (pid <= 0) return @{ @"error": @"No app." };
  if (!AXIsProcessTrusted()) return @{ @"error": @"accessibility" };
  AXUIElementRef app = AXUIElementCreateApplication(pid);
  AXUIElementSetMessagingTimeout(app, 1.5);
  AXUIElementSetAttributeValue(app, CFSTR("AXManualAccessibility"), kCFBooleanTrue);
  NSMutableDictionary *out = [NSMutableDictionary dictionary];
  AXUIElementRef win = axElement(app, kAXFocusedWindowAttribute) ?: axElement(app, kAXMainWindowAttribute);
  if (win) out[@"title"] = axString(win, kAXTitleAttribute) ?: @"";
  if (win) { NSString *doc = axString(win, kAXDocumentAttribute); if (doc.length) out[@"document"] = doc; }
  AXUIElementRef foc = axElement(app, kAXFocusedUIElementAttribute);
  if (foc) { NSString *sel = axString(foc, kAXSelectedTextAttribute); if (sel.length) out[@"selection"] = clip(sel, 20000); CFRelease(foc); }
  if ([a[@"text"] boolValue] && win) {
    NSMutableArray *parts = [NSMutableArray array]; NSUInteger total = 0, nodes = 0;
    NSUInteger max = [a[@"maxChars"] unsignedIntegerValue] ?: 60000;
    collectText(win, parts, &total, max, 0, &nodes);
    out[@"text"] = [parts componentsJoinedByString:@"\n"];
  }
  if (win) CFRelease(win);
  CFRelease(app);
  return out;
}

static BOOL axRect(AXUIElementRef el, CGRect *r) {
  CFTypeRef pv = NULL, sv = NULL; CGPoint p; CGSize z;
  if (AXUIElementCopyAttributeValue(el, kAXPositionAttribute, &pv) != kAXErrorSuccess || !pv) return NO;
  if (AXUIElementCopyAttributeValue(el, kAXSizeAttribute, &sv) != kAXErrorSuccess || !sv) { CFRelease(pv); return NO; }
  BOOL ok = AXValueGetValue((AXValueRef)pv, kAXValueTypeCGPoint, &p) && AXValueGetValue((AXValueRef)sv, kAXValueTypeCGSize, &z);
  CFRelease(pv); CFRelease(sv);
  if (!ok || !isfinite(p.x) || !isfinite(p.y) || !isfinite(z.width) || !isfinite(z.height)) return NO;
  *r = CGRectMake(p.x, p.y, z.width, z.height);
  return YES;
}

static void collectLines(AXUIElementRef el, NSMutableArray *out, int depth, NSUInteger *nodes) {
  if (!el || depth > 90 || ++*nodes > 9000 || out.count > 1500) return;
  NSString *role = axString(el, kAXRoleAttribute) ?: @"";
  if ([role isEqualToString:@"AXStaticText"]) {
    NSString *v = axString(el, kAXValueAttribute);
    CGRect r;
    if (v.length && axRect(el, &r) && r.size.width > 0) [out addObject:@{ @"text": clip(v, 2000), @"x": @(r.origin.x), @"y": @(r.origin.y), @"w": @(r.size.width), @"h": @(r.size.height) }];
    return;
  }
  CFTypeRef kids = NULL;
  if (AXUIElementCopyAttributeValue(el, kAXChildrenAttribute, &kids) != kAXErrorSuccess || !kids) return;
  if (CFGetTypeID(kids) == CFArrayGetTypeID()) {
    CFArrayRef arr = (CFArrayRef)kids;
    for (CFIndex i = 0; i < CFArrayGetCount(arr); i++) collectLines((AXUIElementRef)CFArrayGetValueAtIndex(arr, i), out, depth + 1, nodes);
  }
  CFRelease(kids);
}

static id opLines(NSDictionary *a) {
  pid_t pid = (pid_t)[a[@"pid"] intValue];
  if (pid <= 0) return @{ @"error": @"No app." };
  if (!AXIsProcessTrusted()) return @{ @"error": @"accessibility" };
  AXUIElementRef app = AXUIElementCreateApplication(pid);
  AXUIElementSetMessagingTimeout(app, 1.5);
  AXUIElementSetAttributeValue(app, CFSTR("AXManualAccessibility"), kCFBooleanTrue);
  AXUIElementRef win = axElement(app, kAXFocusedWindowAttribute) ?: axElement(app, kAXMainWindowAttribute);
  if ([a[@"enhanced"] isKindOfClass:[NSNumber class]]) AXUIElementSetAttributeValue(app, CFSTR("AXEnhancedUserInterface"), [a[@"enhanced"] boolValue] ? kCFBooleanTrue : kCFBooleanFalse);
  NSMutableDictionary *out = [NSMutableDictionary dictionary];
  if (win) {
    CGRect wr; if (axRect(win, &wr)) out[@"window"] = @{ @"x": @(wr.origin.x), @"y": @(wr.origin.y), @"w": @(wr.size.width), @"h": @(wr.size.height) };
    out[@"title"] = axString(win, kAXTitleAttribute) ?: @"";
    NSMutableArray *lines = [NSMutableArray array]; NSUInteger nodes = 0;
    collectLines(win, lines, 0, &nodes);
    out[@"lines"] = lines;
    CFRelease(win);
  }
  CFRelease(app);
  return out;
}

static id opOcr(NSDictionary *a) {
  NSString *file = str(a[@"path"]);
  if (!file.length) return @{ @"error": @"No image." };
  VNRecognizeTextRequest *req = [VNRecognizeTextRequest new];
  req.recognitionLevel = VNRequestTextRecognitionLevelAccurate;
  req.usesLanguageCorrection = YES;
  NSArray *langs = [a[@"languages"] isKindOfClass:[NSArray class]] ? a[@"languages"] : @[@"zh-Hans", @"zh-Hant", @"en-US"];
  req.recognitionLanguages = langs;
  VNImageRequestHandler *h = [[VNImageRequestHandler alloc] initWithURL:[NSURL fileURLWithPath:file] options:@{}];
  NSError *err = nil;
  if (![h performRequests:@[req] error:&err]) return @{ @"error": err.localizedDescription ?: @"Could not read the image." };
  NSMutableArray *out = [NSMutableArray array];
  for (VNRecognizedTextObservation *o in req.results) {
    VNRecognizedText *t = [o topCandidates:1].firstObject;
    if (!t.string.length) continue;
    CGRect b = o.boundingBox;
    [out addObject:@{ @"text": t.string, @"x": @(b.origin.x), @"y": @(1 - b.origin.y - b.size.height), @"w": @(b.size.width), @"h": @(b.size.height) }];
  }
  return @{ @"lines": out };
}

static id runOp(NSString *op, NSDictionary *a) {
  if ([op isEqualToString:@"access"]) return opAccess(a);
  if ([op isEqualToString:@"request"]) return opRequest(a);
  if ([op isEqualToString:@"calendars"]) return opCalendars(a);
  if ([op isEqualToString:@"events"]) return opEvents(a);
  if ([op isEqualToString:@"addEvent"]) return opAddEvent(a);
  if ([op isEqualToString:@"reminders"]) return opReminders(a);
  if ([op isEqualToString:@"addReminder"]) return opAddReminder(a);
  if ([op isEqualToString:@"completeReminder"]) return opCompleteReminder(a);
  if ([op isEqualToString:@"contacts"]) return opContacts(a);
  if ([op isEqualToString:@"front"]) return opFront(a);
  if ([op isEqualToString:@"micApps"]) return opMicApps(a);
  if ([op isEqualToString:@"sound"]) return opSound(a);
  if ([op isEqualToString:@"soundLevel"]) return opSoundLevel(a);
  if ([op isEqualToString:@"screens"]) return opScreens(a);
  if ([op isEqualToString:@"focus"]) return opFocus(a);
  if ([op isEqualToString:@"lines"]) return opLines(a);
  if ([op isEqualToString:@"ocr"]) return opOcr(a);
  return handsOp(op, a) ?: @{ @"error": @"Unknown operation." };
}

static std::string runJson(const std::string &op, const std::string &json) {
  @autoreleasepool {
    NSData *d = nil;
    @try {
      id args = [NSJSONSerialization JSONObjectWithData:[NSData dataWithBytes:json.data() length:json.size()] options:0 error:nil];
      id r = runOp([NSString stringWithUTF8String:op.c_str()], [args isKindOfClass:[NSDictionary class]] ? args : @{});
      d = [NSJSONSerialization dataWithJSONObject:r ?: @{} options:0 error:nil];
    } @catch (NSException *ex) { d = nil; }
    if (!d) d = [NSJSONSerialization dataWithJSONObject:@{ @"error": @"Could not read that." } options:0 error:nil];
    return std::string((const char *)d.bytes, d.length);
  }
}

static std::string stringArg(napi_env env, napi_value v) {
  size_t len = 0;
  if (napi_get_value_string_utf8(env, v, NULL, 0, &len) != napi_ok) return "";
  std::string s(len + 1, '\0');
  napi_get_value_string_utf8(env, v, &s[0], len + 1, &len);
  s.resize(len);
  return s;
}

static napi_value Call(napi_env env, napi_callback_info info) {
  size_t argc = 2; napi_value argv[2], out;
  napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
  std::string r = runJson(argc > 0 ? stringArg(env, argv[0]) : "", argc > 1 ? stringArg(env, argv[1]) : "{}");
  napi_create_string_utf8(env, r.data(), r.size(), &out);
  return out;
}

struct Job { std::string op, json, result; napi_deferred done; napi_async_work work; };

static napi_value CallAsync(napi_env env, napi_callback_info info) {
  size_t argc = 2; napi_value argv[2], promise, name;
  napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
  Job *job = new Job{ argc > 0 ? stringArg(env, argv[0]) : "", argc > 1 ? stringArg(env, argv[1]) : "{}", "", NULL, NULL };
  napi_create_promise(env, &job->done, &promise);
  napi_create_string_utf8(env, "brokkit", NAPI_AUTO_LENGTH, &name);
  napi_create_async_work(env, NULL, name,
    [](napi_env, void *data) { Job *j = (Job *)data; j->result = runJson(j->op, j->json); },
    [](napi_env e, napi_status, void *data) {
      Job *j = (Job *)data; napi_value v;
      napi_create_string_utf8(e, j->result.data(), j->result.size(), &v);
      napi_resolve_deferred(e, j->done, v);
      napi_delete_async_work(e, j->work);
      delete j;
    }, job, &job->work);
  napi_queue_async_work(env, job->work);
  return promise;
}

static napi_value Init(napi_env env, napi_value exports) {
  AXUIElementRef everything = AXUIElementCreateSystemWide(); AXUIElementSetMessagingTimeout(everything, 1.0); CFRelease(everything);
  napi_value fn; napi_create_function(env, "call", NAPI_AUTO_LENGTH, Call, NULL, &fn);
  napi_set_named_property(env, exports, "call", fn);
  napi_create_function(env, "callAsync", NAPI_AUTO_LENGTH, CallAsync, NULL, &fn);
  napi_set_named_property(env, exports, "callAsync", fn);
  return exports;
}

NAPI_MODULE(NODE_GYP_MODULE_NAME, Init)
