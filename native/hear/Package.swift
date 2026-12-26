// swift-tools-version:6.2
import PackageDescription

// brok-hear: speech to text on this Mac for Brok's backend. The engines and the versions they are pinned to come from
// OpenMausBot's native/pointer (third_party/openmausbot). They run on Apple silicon only.
let package = Package(
    name: "hear",
    platforms: [.macOS(.v14)],
    products: [.executable(name: "brok-hear", targets: ["brok-hear"])],
    dependencies: [
        .package(url: "https://github.com/argmaxinc/argmax-oss-swift.git", exact: "1.1.1"),
        // No traits: speech to text only, without its text-to-speech, diarization and prebuilt text-normalization parts.
        .package(url: "https://github.com/FluidInference/FluidAudio.git", exact: "0.18.6", traits: []),
    ],
    targets: [
        .target(name: "HearCore"),
        .target(name: "HearEngines", dependencies: [
            "HearCore",
            .product(name: "WhisperKit", package: "argmax-oss-swift"),
            .product(name: "FluidAudio", package: "FluidAudio"),
        ]),
        .executableTarget(name: "brok-hear", dependencies: ["HearCore", "HearEngines"]),
        .testTarget(name: "HearCoreTests", dependencies: ["HearCore"]),
    ],
    swiftLanguageModes: [.v5]
)
