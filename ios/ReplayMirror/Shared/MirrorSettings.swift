import Foundation

enum MirrorSettings {
    static let appGroupIdentifier = "group.com.pui-core.mirrorphone"
    static let senderURLKey = "ReplayMirrorSenderURL"
    static let defaultSenderURL = "ws://127.0.0.1:8787/ws/sender"

    static var sharedDefaults: UserDefaults {
        UserDefaults(suiteName: appGroupIdentifier) ?? .standard
    }

    static func loadSenderURLString() -> String {
        sharedDefaults.string(forKey: senderURLKey) ?? defaultSenderURL
    }

    static func loadSenderURL() -> URL? {
        URL(string: loadSenderURLString())
    }

    static func saveSenderURL(_ value: String) {
        sharedDefaults.set(value.trimmingCharacters(in: .whitespacesAndNewlines), forKey: senderURLKey)
    }
}
