import Foundation

/// Spec 7.5: the saved game (looks, difficulty, best scores, mute) lives in UserDefaults under a versioned key.
/// The page owns the format (see `S` in web/index.html); this side stores the JSON string it sends and
/// hands it back at launch. Purchases must never be stored only here: StoreKit 2 is the source of truth.
enum Persistence {
    private static let key = "fall-line-yeti.v2"

    static func saveJSON(_ json: String) {
        // only keep it if it parses, so a bad write can never break the next launch
        guard isValidJSONObject(json) else { return }
        UserDefaults.standard.set(json, forKey: key)
    }

    /// The saved JSON, safe to inline into a script as a JavaScript object literal, or nil if none.
    static func loadJSON() -> String? {
        guard let json = UserDefaults.standard.string(forKey: key), isValidJSONObject(json) else { return nil }
        return json
    }

    private static func isValidJSONObject(_ json: String) -> Bool {
        guard let data = json.data(using: .utf8),
              let object = try? JSONSerialization.jsonObject(with: data) else { return false }
        return object is [String: Any]
    }
}
