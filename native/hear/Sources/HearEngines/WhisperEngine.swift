// From OpenMausBot's native/pointer/Sources/PointerVoice/WhisperEngine.swift, Copyright 2026 Supamaus Software Private Limited and OpenMausBot
// contributors, under the Apache License, Version 2.0 (third_party/openmausbot). Changed for Brok: it is built on HearCore, and
// may be told the language spoken.

import Foundation
import HearCore
import WhisperKit

/// Whisper through WhisperKit, from a folder holding the model's Core ML files and its tokenizer, so loading never
/// downloads anything. The language is detected from the speech unless it is given.
public final class WhisperEngine: SpeechEngine, @unchecked Sendable {
    private var kit: WhisperKit?

    public init() {}

    public func load(folder: URL) async throws {
        // WhisperKit 1.1.1 fetches a tokenizer from the network when it finds none on disk: never let it look.
        guard FileManager.default.fileExists(atPath: folder.appendingPathComponent("tokenizer.json").path) else {
            throw SpeechEngineError.notLoaded
        }
        let config = WhisperKitConfig(
            modelFolder: folder.path, tokenizerFolder: folder, verbose: false, logLevel: .error,
            prewarm: false, load: true, download: false
        )
        kit = try await WhisperKit(config)
    }

    public func hear(_ samples: [Float], language: String?) async throws -> Heard {
        guard let kit else { throw SpeechEngineError.notLoaded }
        let options = DecodingOptions(
            verbose: false, task: .transcribe, language: language, detectLanguage: language == nil,
            skipSpecialTokens: true, wordTimestamps: true, suppressBlank: true
        )
        let results = try await kit.transcribe(audioArray: samples, decodeOptions: options)
        let segments = results.flatMap(\.segments)
        let words = segments.flatMap { $0.words ?? [] }.map { HeardWord(text: $0.word, start: Double($0.start), end: Double($0.end)) }
        let text = segments.map { SpeechGate.clean($0.text) }.filter { !$0.isEmpty }.joined(separator: " ")
        return Heard(text: text, words: words)
    }
}
