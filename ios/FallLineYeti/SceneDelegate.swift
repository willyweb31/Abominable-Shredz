// xcode: set sdk=iOS

import UIKit

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private var game: GameViewController?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: windowScene)
        let game = GameViewController()
        window.rootViewController = game
        window.makeKeyAndVisible()
        self.window = window
        self.game = game
    }

    // Spec 7.2: pause when the app leaves the foreground (call, app switcher, Control Center, lock).
    // On return the game stays on the pause screen; it never resumes a run by itself.
    func sceneWillResignActive(_ scene: UIScene) {
        game?.pauseGame()
    }

    func sceneDidEnterBackground(_ scene: UIScene) {
        game?.pauseGame()
    }
}
