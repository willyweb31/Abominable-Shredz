import UIKit

/// Spec 4.1: light impact on jump and landing, medium on a soft hit, heavy on a hard hit,
/// success on a shield or hot wax pickup. UIKit feedback generators already respect the
/// system haptics setting, so nothing extra is needed for that.
final class Haptics {
    private let light = UIImpactFeedbackGenerator(style: .light)
    private let medium = UIImpactFeedbackGenerator(style: .medium)
    private let heavy = UIImpactFeedbackGenerator(style: .heavy)
    private let notify = UINotificationFeedbackGenerator()

    /// Warm up the Taptic Engine so the first hit of a run is not late.
    func prepare() {
        light.prepare(); medium.prepare(); heavy.prepare(); notify.prepare()
    }

    func play(_ kind: String) {
        switch kind {
        case "light": light.impactOccurred(); light.prepare()
        case "medium": medium.impactOccurred(); medium.prepare()
        case "heavy": heavy.impactOccurred(); heavy.prepare()
        case "success": notify.notificationOccurred(.success); notify.prepare()
        default: break
        }
    }
}
