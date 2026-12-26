// From OpenMausBot's native/pointer/Sources/PointerVoice/Engines.swift, Copyright 2026 Supamaus Software Private Limited and OpenMausBot
// contributors, under the Apache License, Version 2.0 (third_party/openmausbot). Changed for Brok: it is built on HearCore, and
// knows which engines this Mac can run.

import Foundation
import HearCore

/// The engine for a model, made empty; it loads when first asked.
public enum SpeechEngines {
    public static func make(_ kind: SpeechEngineKind) throws -> SpeechEngine {
        guard available.contains(kind) else { throw SpeechEngineError.unavailable }
        switch kind {
        case .whisper: return WhisperEngine()
        case .parakeet: return ParakeetEngine()
        case .apple:
            guard #available(macOS 26.0, *) else { throw SpeechEngineError.unavailable }
            return AppleEngine()
        }
    }

    /// The engines this Mac can run. Local models need Apple silicon: on an Intel Mac the engines are built in but never
    /// started. Apple's recognizer needs macOS 26 or later.
    public static var available: [SpeechEngineKind] {
        #if arch(arm64)
        return SpeechEngineKind.allCases.filter { kind in
            guard kind == .apple else { return true }
            if #available(macOS 26.0, *) { return AppleEngine.available }
            return false
        }
        #else
        return []
        #endif
    }
}

public enum SpeechEngineError: Error {
    case notLoaded, unavailable
}
