import AVFAudio
import CoreMedia
import Foundation
import HearCore
import Speech

/// Apple's own recognizer: SpeechAnalyzer and SpeechTranscriber, built into macOS 26 and later. It runs on this Mac.
/// Its language files belong to macOS, which downloads one the first time it is needed and keeps it; Brok keeps none.
@available(macOS 26.0, *)
public final class AppleEngine: SpeechEngine, @unchecked Sendable {
    public enum Failure: Error { case language, audio }

    public init() {}

    /// Whether this Mac can run it at all.
    public static var available: Bool { SpeechTranscriber.isAvailable }

    /// Nothing to load from a folder: the files for the language this Mac is set to are got ready instead, so the first
    /// recording is not kept waiting on a download.
    public func load(folder: URL) async throws {
        _ = try await transcriber(language: nil)
    }

    public func hear(_ samples: [Float], language: String?) async throws -> Heard {
        let transcriber = try await transcriber(language: language)
        let analyzer = SpeechAnalyzer(modules: [transcriber])
        let input = try await Self.buffer(samples, as: SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [transcriber]))
        let collected = Task {
            var all: [SpeechTranscriber.Result] = []
            for try await result in transcriber.results { all.append(result) }
            return all
        }
        let (stream, feed) = AsyncStream.makeStream(of: AnalyzerInput.self)
        feed.yield(AnalyzerInput(buffer: input))
        feed.finish()
        if let end = try await analyzer.analyzeSequence(stream) {
            try await analyzer.finalizeAndFinish(through: end)
        } else {
            await analyzer.cancelAndFinishNow()
        }
        return Self.heard(try await collected.value)
    }

    /// A transcriber for the language spoken, or this Mac's own when it is not known, with its files installed.
    private func transcriber(language: String?) async throws -> SpeechTranscriber {
        let wanted = language.map { Locale(identifier: $0) } ?? Locale.current
        guard let locale = await SpeechTranscriber.supportedLocale(equivalentTo: wanted) else { throw Failure.language }
        let transcriber = SpeechTranscriber(locale: locale, transcriptionOptions: [], reportingOptions: [], attributeOptions: [.audioTimeRange])
        if await AssetInventory.status(forModules: [transcriber]) != .installed,
           let request = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
            try await request.downloadAndInstall()
        }
        return transcriber
    }

    /// Brok's 16 kHz mono floats as one buffer in the format the analyzer asks for.
    private static func buffer(_ samples: [Float], as wanted: AVAudioFormat?) throws -> AVAudioPCMBuffer {
        guard let given = AVAudioFormat(standardFormatWithSampleRate: PcmAudio.sampleRate, channels: 1),
              let source = AVAudioPCMBuffer(pcmFormat: given, frameCapacity: AVAudioFrameCount(samples.count)) else { throw Failure.audio }
        source.frameLength = source.frameCapacity
        samples.withUnsafeBufferPointer { source.floatChannelData![0].update(from: $0.baseAddress!, count: samples.count) }
        guard let wanted, wanted != given else { return source }
        guard let converter = AVAudioConverter(from: given, to: wanted),
              let out = AVAudioPCMBuffer(pcmFormat: wanted, frameCapacity: AVAudioFrameCount(Double(samples.count) * wanted.sampleRate / given.sampleRate) + 1024) else { throw Failure.audio }
        var fed = false, problem: NSError?
        converter.convert(to: out, error: &problem) { _, status in
            if fed { status.pointee = .endOfStream; return nil }
            fed = true; status.pointee = .haveData; return source
        }
        if let problem { throw problem }
        return out
    }

    /// The results as Brok's words, each with the time it was said, so the speech gate can check them like any engine's.
    private static func heard(_ results: [SpeechTranscriber.Result]) -> Heard {
        var words: [HeardWord] = []
        for result in results {
            for run in result.text.runs {
                guard let range = run.audioTimeRange else { continue }
                let text = String(result.text[run.range].characters).trimmingCharacters(in: .whitespacesAndNewlines)
                if !text.isEmpty { words.append(HeardWord(text: text, start: range.start.seconds, end: range.end.seconds)) }
            }
        }
        let text = results.map { String($0.text.characters).trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }.joined(separator: " ")
        return Heard(text: text, words: words)
    }
}
