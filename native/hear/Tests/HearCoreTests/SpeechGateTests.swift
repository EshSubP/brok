// From OpenMausBot's native/pointer/Tests/PointerCoreTests/VoiceTests.swift, Copyright 2026 Supamaus Software Private Limited and OpenMausBot
// contributors, under the Apache License, Version 2.0 (third_party/openmausbot). Changed for Brok: only the speech gate's tests are kept.

import Foundation
import XCTest
@testable import HearCore

final class SpeechGateTests: XCTestCase {
    private func tone(_ seconds: Double, level: Float) -> [Float] {
        (0..<Int(seconds * PcmAudio.sampleRate)).map { level * sin(Float($0) * 0.2) }
    }

    func testSilenceIsNeverWords() {
        let quiet = tone(2, level: 0.001)
        let invented = Heard(text: "Thank you for watching.", words: [HeardWord(text: "Thank", start: 0.2, end: 0.5)])
        XCTAssertEqual(SpeechGate.kept(invented, samples: quiet), Heard(text: "", words: []))
    }

    func testWordsInSilenceAreDroppedAndTheRestKept() {
        let audio = tone(1, level: 0.1) + tone(2, level: 0)
        let heard = Heard(text: "hello there you", words: [
            HeardWord(text: " hello", start: 0.1, end: 0.4), HeardWord(text: " there", start: 0.5, end: 0.8),
            HeardWord(text: " you", start: 2.5, end: 2.7),
        ])
        let kept = SpeechGate.kept(heard, samples: audio)
        XCTAssertEqual(kept.words.map(\.text), ["hello", "there"])
        XCTAssertEqual(kept.text, "hello there")
    }

    func testMarkersAndEngineTokensAreNotSpeech() {
        XCTAssertTrue(SpeechGate.isMarker("[BLANK_AUDIO]"))
        XCTAssertTrue(SpeechGate.isMarker("(music)"))
        XCTAssertTrue(SpeechGate.isMarker("♪"))
        XCTAssertFalse(SpeechGate.isMarker("hello"))
        XCTAssertEqual(SpeechGate.clean("<|en|> hi <|0.00|>"), "hi")
    }

    func testRecordingsReadAsLittleEndianFloats() throws {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("voice-\(UUID().uuidString).pcm")
        defer { try? FileManager.default.removeItem(at: file) }
        let values: [Float] = [0, 0.5, -0.25]
        try Data(values.flatMap { withUnsafeBytes(of: $0.bitPattern.littleEndian, Array.init) }).write(to: file)
        XCTAssertEqual(try PcmAudio.read(file), values)
    }
}
