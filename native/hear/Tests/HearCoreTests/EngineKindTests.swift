import XCTest
@testable import HearCore

final class EngineKindTests: XCTestCase {
    func testOnlyAppleKeepsNoFolder() {
        XCTAssertEqual(SpeechEngineKind.allCases.filter { !$0.hasFolder }, [.apple])
        XCTAssertEqual(SpeechEngineKind(rawValue: "apple"), .apple)
    }
}
