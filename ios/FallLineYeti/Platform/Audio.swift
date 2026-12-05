import AVFoundation

/// Spec 7.4: the ambient category mixes with the player's music and stays silent when the ringer switch is off.
/// The page also sets `navigator.audioSession.type = "ambient"` (iOS 16.4+), which covers its Web Audio beeps.
enum Audio {
    static func configureSession() {
        do {
            try AVAudioSession.sharedInstance().setCategory(.ambient, mode: .default)
            try AVAudioSession.sharedInstance().setActive(true)
        } catch {
            // Sound is optional; the game keeps running without it.
        }
    }
}
