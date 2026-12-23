{
  "targets": [
    {
      "target_name": "brokkit",
      "sources": ["brokkit.mm", "hands.mm", "sound.mm"],
      "libraries": ["-framework Foundation", "-framework EventKit", "-framework Contacts", "-framework AppKit", "-framework ApplicationServices", "-framework Vision", "-framework Carbon", "-framework CoreAudio"],
      "xcode_settings": { "CLANG_ENABLE_OBJC_ARC": "YES", "OTHER_CFLAGS": ["-fobjc-arc"], "MACOSX_DEPLOYMENT_TARGET": "13.0" }
    }
  ]
}
