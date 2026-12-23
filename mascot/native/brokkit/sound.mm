#import <CoreAudio/CoreAudio.h>
#include <vector>
#import "sound.h"

static const AudioObjectPropertyElement kElements[] = { kAudioObjectPropertyElementMain, 1, 2 };

static AudioObjectPropertyAddress address(AudioObjectPropertySelector what, AudioObjectPropertyScope scope, AudioObjectPropertyElement element = kAudioObjectPropertyElementMain) {
  return { what, scope, element };
}

static NSString *textOf(AudioObjectID device, AudioObjectPropertySelector what) {
  AudioObjectPropertyAddress at = address(what, kAudioObjectPropertyScopeGlobal);
  CFStringRef raw = NULL;
  UInt32 size = sizeof(raw);
  return AudioObjectGetPropertyData(device, &at, 0, NULL, &size, &raw) == noErr && raw ? CFBridgingRelease(raw) : @"";
}

static UInt32 numberOf(AudioObjectID device, AudioObjectPropertyAddress at) {
  UInt32 value = 0, size = sizeof(value);
  return AudioObjectGetPropertyData(device, &at, 0, NULL, &size, &value) == noErr ? value : 0;
}

static std::vector<AudioObjectID> allDevices() {
  AudioObjectPropertyAddress at = address(kAudioHardwarePropertyDevices, kAudioObjectPropertyScopeGlobal);
  UInt32 size = 0;
  if (AudioObjectGetPropertyDataSize(kAudioObjectSystemObject, &at, 0, NULL, &size) != noErr) return {};
  std::vector<AudioObjectID> all(size / sizeof(AudioObjectID));
  if (AudioObjectGetPropertyData(kAudioObjectSystemObject, &at, 0, NULL, &size, all.data()) != noErr) return {};
  all.resize(size / sizeof(AudioObjectID));
  return all;
}

static BOOL carries(AudioObjectID device, AudioObjectPropertyScope scope) {
  AudioObjectPropertyAddress at = address(kAudioDevicePropertyStreams, scope);
  UInt32 size = 0;
  return AudioObjectGetPropertyDataSize(device, &at, 0, NULL, &size) == noErr && size > 0;
}

static NSString *kindOf(AudioObjectID device) {
  switch (numberOf(device, address(kAudioDevicePropertyTransportType, kAudioObjectPropertyScopeGlobal))) {
    case kAudioDeviceTransportTypeBuiltIn: return @"builtin";
    case kAudioDeviceTransportTypeUSB: return @"usb";
    case kAudioDeviceTransportTypeBluetooth:
    case kAudioDeviceTransportTypeBluetoothLE: return @"bluetooth";
    case kAudioDeviceTransportTypeHDMI:
    case kAudioDeviceTransportTypeDisplayPort: return @"monitor";
    case kAudioDeviceTransportTypeAirPlay: return @"airplay";
    case kAudioDeviceTransportTypeVirtual:
    case kAudioDeviceTransportTypeAggregate: return @"virtual";
    case kAudioDeviceTransportTypeContinuityCaptureWired:
    case kAudioDeviceTransportTypeContinuityCaptureWireless: return @"phone";
    default: return @"other";
  }
}

static id levelOf(AudioObjectID device, AudioObjectPropertyScope scope) {
  for (AudioObjectPropertyElement element : kElements) {
    AudioObjectPropertyAddress at = address(kAudioDevicePropertyVolumeScalar, scope, element);
    Boolean settable = false;
    if (!AudioObjectHasProperty(device, &at) || AudioObjectIsPropertySettable(device, &at, &settable) != noErr || !settable) continue;
    Float32 value = 0;
    UInt32 size = sizeof(value);
    if (AudioObjectGetPropertyData(device, &at, 0, NULL, &size, &value) == noErr) return @((int)lroundf(value * 100));
  }
  return [NSNull null];
}

static NSDictionary *sideOf(AudioObjectID device, AudioObjectPropertyScope scope, AudioObjectID usual) {
  return @{ @"level": levelOf(device, scope), @"muted": @(numberOf(device, address(kAudioDevicePropertyMute, scope)) != 0), @"usual": @(device == usual) };
}

id opSound(NSDictionary *args) {
  AudioObjectID mic = numberOf(kAudioObjectSystemObject, address(kAudioHardwarePropertyDefaultInputDevice, kAudioObjectPropertyScopeGlobal));
  AudioObjectID speaker = numberOf(kAudioObjectSystemObject, address(kAudioHardwarePropertyDefaultOutputDevice, kAudioObjectPropertyScopeGlobal));
  NSMutableArray *out = [NSMutableArray array];
  for (AudioObjectID device : allDevices()) {
    if (numberOf(device, address(kAudioDevicePropertyIsHidden, kAudioObjectPropertyScopeGlobal))) continue;
    NSMutableDictionary *one = [@{ @"name": textOf(device, kAudioObjectPropertyName), @"kind": kindOf(device) } mutableCopy];
    if (carries(device, kAudioObjectPropertyScopeInput)) one[@"mic"] = sideOf(device, kAudioObjectPropertyScopeInput, mic);
    if (carries(device, kAudioObjectPropertyScopeOutput)) one[@"speaker"] = sideOf(device, kAudioObjectPropertyScopeOutput, speaker);
    [out addObject:one];
  }
  return @{ @"devices": out };
}

id opSoundLevel(NSDictionary *args) {
  AudioObjectPropertyScope scope = [args[@"side"] isEqual:@"mic"] ? kAudioObjectPropertyScopeInput : kAudioObjectPropertyScopeOutput;
  Float32 value = MAX(0, MIN(100, [args[@"level"] floatValue])) / 100;
  for (AudioObjectID device : allDevices()) {
    if (![textOf(device, kAudioObjectPropertyName) isEqualToString:args[@"name"] ?: @""] || !carries(device, scope)) continue;
    BOOL done = NO;
    for (AudioObjectPropertyElement element : kElements) {
      AudioObjectPropertyAddress at = address(kAudioDevicePropertyVolumeScalar, scope, element);
      if (AudioObjectHasProperty(device, &at) && AudioObjectSetPropertyData(device, &at, 0, NULL, sizeof(value), &value) == noErr) done = YES;
      if (done && element == kAudioObjectPropertyElementMain) break;
    }
    AudioObjectPropertyAddress mute = address(kAudioDevicePropertyMute, scope);
    UInt32 off = 0;
    if (done && value > 0 && AudioObjectHasProperty(device, &mute)) AudioObjectSetPropertyData(device, &mute, 0, NULL, sizeof(off), &off);
    return @{ @"ok": @(done) };
  }
  return @{ @"ok": @NO };
}
