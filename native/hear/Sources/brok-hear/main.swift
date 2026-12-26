import Foundation
import HearCore
import HearEngines

// brok-hear: speech to text on this Mac. Brok's backend starts it and talks to it in lines of JSON (backend/localhear.mjs).
//   brok-hear --engines: prints {"type":"engines","engines":["whisper","parakeet","apple"]}, the engines this Mac can
//   run, and ends. Without it:
//   in:  {"type":"load","engine":"whisper","folder":"/…"}   (an engine with no folder, such as apple, is sent none)
//        {"type":"transcribe","job":1,"file":"/….pcm","engine":"whisper","folder":"/…","language":"en"}
//        {"type":"unload"}
//   out: {"type":"ready","supported":true,"engines":["whisper","parakeet","apple"]}
//        {"type":"transcript","job":1,"text":"…","ms":120}
//        {"type":"failed","job":1,"reason":"…"}
// One model is loaded at a time and stays loaded until another is asked for. Commands are done one after another.
// It ends when its input closes, so it never outlives the backend.

struct Command: Decodable, Sendable {
    let type: String
    let job: Int?
    let file: String?
    let engine: String?
    let folder: String?
    let language: String?

    /// The model a command names: a known engine and, for one that keeps its model in a folder, an absolute folder.
    var model: Model? {
        guard let engine, let kind = SpeechEngineKind(rawValue: engine) else { return nil }
        guard kind.hasFolder else { return Model(kind: kind, folder: "") }
        guard let folder, folder.hasPrefix("/") else { return nil }
        return Model(kind: kind, folder: folder)
    }
}

struct Model: Equatable, Sendable {
    let kind: SpeechEngineKind
    let folder: String
}

func send(_ fields: [String: Any]) {
    guard var line = try? JSONSerialization.data(withJSONObject: fields) else { return }
    line.append(0x0a)
    FileHandle.standardOutput.write(line)
}

actor Hearer {
    private var engine: SpeechEngine?
    private var loaded: Model?

    private func engine(for model: Model) async throws -> SpeechEngine {
        if let engine, loaded == model { return engine }
        engine = nil
        loaded = nil
        let made = try SpeechEngines.make(model.kind)
        try await made.load(folder: URL(fileURLWithPath: model.folder))
        engine = made
        loaded = model
        return made
    }

    private func hear(file: String, model: Model, language: String?) async throws -> String {
        let engine = try await engine(for: model)
        let samples = try PcmAudio.read(URL(fileURLWithPath: file))
        guard SpeechGate.anySpeech(samples) else { return "" }
        return SpeechGate.kept(try await engine.hear(samples, language: language), samples: samples).text
    }

    func run(_ command: Command) async {
        switch command.type {
        case "load":
            if let model = command.model { _ = try? await engine(for: model) }
        case "unload":
            engine = nil
            loaded = nil
        case "transcribe":
            guard let job = command.job else { return }
            guard let model = command.model, let file = command.file, file.hasPrefix("/") else {
                return send(["type": "failed", "job": job, "reason": "bad request"])
            }
            let began = Date()
            do {
                let text = try await hear(file: file, model: model, language: command.language)
                send(["type": "transcript", "job": job, "text": text, "ms": Int(Date().timeIntervalSince(began) * 1000)])
            } catch {
                send(["type": "failed", "job": job, "reason": "\(error)"])
            }
        default:
            break
        }
    }
}

let engines = SpeechEngines.available.map(\.rawValue)
if CommandLine.arguments.contains("--engines") {
    send(["type": "engines", "engines": engines])
    exit(0)
}

let (commands, feed) = AsyncStream.makeStream(of: Command.self)

Thread.detachNewThread {
    while let line = readLine() {
        if let command = try? JSONDecoder().decode(Command.self, from: Data(line.utf8)) { feed.yield(command) }
    }
    exit(0)
}

Task.detached {
    let hearer = Hearer()
    send(["type": "ready", "supported": !engines.isEmpty, "engines": engines])
    for await command in commands {
        guard !engines.isEmpty else {
            if let job = command.job { send(["type": "failed", "job": job, "reason": "unsupported"]) }
            continue
        }
        await hearer.run(command)
    }
}

dispatchMain()
