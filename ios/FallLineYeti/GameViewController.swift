import UIKit
import WebKit

/// Hosts the bundled web game (web/index.html) full screen in a WKWebView and bridges it to iOS:
/// haptics, saved state in UserDefaults, run-state-aware system UI, lifecycle pause, thermal state,
/// Game Center (Platform/GameCenter.swift) and the cosmetic purchases (Platform/Store.swift).
///
/// Messages are accepted only from the main frame of the bundled page (a file URL inside the app's web folder).
///
/// Page → native, with `window.webkit.messageHandlers.fly.postMessage({type, ...})`:
///   - `{type: "haptic", kind: "light" | "medium" | "heavy" | "success"}`
///   - `{type: "state", state: "menu" | "custom" | "run" | "pause" | "caught" | "over"}`
///   - `{type: "save", json: "<JSON string>", id: <number>}`
///   - `{type: "ready"}` — also sent again by a page reloaded after the web content process ended;
///     native answers with the thermal level, Game Center state and store state.
///   - `{type: "runStarted", runId: string, mode: "scored" | "practice", rating: "blue" | "black" | "double"}`
///   - `{type: "runFinished", runId: string, mode: "scored", rating, metres: int, seconds: number,
///      achievements: [string]}` — sent once, after the local settlement is saved. Achievement keys are
///     "firstTracks", "hatTrick", "afterDark", "cleanLine"; native maps them to `<bundleID>.<key>`.
///   - `{type: "gameCenter", action: "leaderboards"}`
///   - `{type: "store", action: "refresh" | "purchase" | "restore", product: "firstchair" | "jacked" | "husky"}`
///     `product` is required for a purchase and ignored otherwise.
///   Unknown types and actions are ignored.
///
/// Native → page (each guarded with `window.FLY && window.FLY.x && ...`, JSON built with JSONSerialization):
///   - `window.FLY.pause()`
///   - `window.FLY.thermal(level)` — ProcessInfo.ThermalState raw value, 0 nominal ... 3 critical
///   - `window.FLY.saved(id, ok)` — acknowledges a save so the page can confirm an unlock before showing it
///   - `window.FLY.gameCenter({available: bool, authenticated: bool})`
///   - `window.FLY.store({available: bool, products: {<product>: {price: string | null, owned: bool, pending: bool}},
///      active: <product> | null,
///      status: "idle" | "loading" | "purchasing" | "pending" | "cancelled" | "failed" | "purchased" |
///              "restored" | "noPurchases" | "restoreFailed" | "revoked",
///      message: string | null})`
///     `available` is AppStore.canMakePayments; `price` is the store's localized displayPrice, or null if the
///     product didn't load; `active` is the product `status` is about, or null for the whole store; `owned` is verified StoreKit ownership (never derived from the page's save).
final class GameViewController: UIViewController, WKScriptMessageHandler, WKNavigationDelegate {
    private var webView: WKWebView!
    private let haptics = Haptics()
    private var gameState = "menu"
    private var thermalObserver: NSObjectProtocol?

    private var inRun: Bool { gameState == "run" || gameState == "caught" }

    override func loadView() {
        let contentController = WKUserContentController()
        contentController.add(WeakScriptMessageHandler(self), name: "fly")
        Self.installBootScript(in: contentController)

        let config = WKWebViewConfiguration()
        config.userContentController = contentController
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.suppressesIncrementalRendering = true

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.isOpaque = false
        webView.backgroundColor = UIColor(named: "LaunchBackground")
        webView.scrollView.isScrollEnabled = false
        webView.scrollView.bounces = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never   // the page handles the safe area itself
        webView.allowsLinkPreview = false
        #if DEBUG
        if #available(iOS 16.4, *) { webView.isInspectable = true }   // Safari > Develop to debug on device
        #endif
        self.webView = webView
        view = webView
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        GameCenter.shared.presentSignInIfSafe()   // a sign-in sheet that arrived before the window existed
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        guard let page = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "web") else {
            assertionFailure("web/index.html is missing from the app bundle")
            return
        }
        webView.loadFileURL(page, allowingReadAccessTo: page.deletingLastPathComponent())

        GameCenter.shared.host = self
        GameCenter.shared.onChange = { [weak self] in self?.sendGameCenterState() }
        Store.shared.host = self
        Store.shared.onChange = { [weak self] in self?.sendStoreState() }

        thermalObserver = NotificationCenter.default.addObserver(
            forName: ProcessInfo.thermalStateDidChangeNotification, object: nil, queue: .main
        ) { [weak self] _ in
            MainActor.assumeIsolated { self?.sendThermalState() }
        }
    }

    deinit {
        if let thermalObserver { NotificationCenter.default.removeObserver(thermalObserver) }
    }

    /// Hands the saved state to the page before its script runs, so it never touches localStorage on device.
    /// Called again before a reload so the page starts from the latest save, not the launch snapshot.
    private static func installBootScript(in contentController: WKUserContentController) {
        contentController.removeAllUserScripts()
        var boot = "window.__FLY_SAVED = \(Persistence.loadJSON() ?? "null");"
        #if DEBUG
        boot += "window.__FLY_DEBUG = true;"
        #endif
        contentController.addUserScript(WKUserScript(source: boot, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }

    // MARK: System UI (spec 7.1 and 4.1)

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { inRun }
    // During a run, a flick near the top or bottom edge must not open Notification Center or Control Center.
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { inRun ? [.top, .bottom] : [] }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .portrait }

    // MARK: Calls into the page

    func pauseGame() {
        webView?.evaluateJavaScript("window.FLY && window.FLY.pause()", completionHandler: nil)
    }

    private func sendThermalState() {
        let level = ProcessInfo.processInfo.thermalState.rawValue   // 0 nominal ... 3 critical
        webView?.evaluateJavaScript("window.FLY && window.FLY.thermal(\(level))", completionHandler: nil)
    }

    private func sendGameCenterState() {
        let gc = GameCenter.shared
        call("gameCenter", ["available": gc.available, "authenticated": gc.authenticated])
    }

    private func sendStoreState() {
        let store = Store.shared
        call("store", [
            "available": store.available,
            "products": Dictionary(uniqueKeysWithValues: Store.Item.allCases.map { item in
                (item.rawValue, ["price": store.price(item) ?? NSNull(), "owned": store.owned.contains(item),
                                 "pending": store.pending.contains(item)] as [String: Any])
            }),
            "active": store.active?.rawValue ?? NSNull(),
            "status": store.status.rawValue,
            "message": store.message ?? NSNull()
        ])
    }

    /// Calls `window.FLY.<name>(<payload>)` if the page defines it. The payload is serialized by
    /// JSONSerialization, so strings from the store (prices, messages) are always escaped safely.
    private func call(_ name: String, _ payload: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: payload),
              let json = String(data: data, encoding: .utf8) else { return }
        webView?.evaluateJavaScript("window.FLY && window.FLY.\(name) && window.FLY.\(name)(\(json))", completionHandler: nil)
    }

    // MARK: Messages from the page

    /// Only the bundled page's main frame may use the bridge.
    private func isTrusted(_ message: WKScriptMessage) -> Bool {
        guard message.frameInfo.isMainFrame, let url = message.frameInfo.request.url, url.isFileURL,
              let web = Bundle.main.url(forResource: "web", withExtension: nil) else { return false }
        let root = web.standardizedFileURL.resolvingSymlinksInPath().path + "/"
        return url.standardizedFileURL.resolvingSymlinksInPath().path.hasPrefix(root)
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard isTrusted(message), let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        switch type {
        case "haptic":
            haptics.play(body["kind"] as? String ?? "")
        case "state":
            gameState = body["state"] as? String ?? "menu"
            setNeedsUpdateOfHomeIndicatorAutoHidden()
            setNeedsUpdateOfScreenEdgesDeferringSystemGestures()
            if inRun { haptics.prepare() }
            GameCenter.shared.setGameState(gameState)   // sign-in UI waits until the run is over
        case "save":
            guard let json = body["json"] as? String else { return }
            let stored = Persistence.saveJSON(json)
            // Saves that carry an id (unlocks) wait for this reply before the page shows them as done.
            if let id = (body["id"] as? NSNumber)?.intValue {
                webView?.evaluateJavaScript("window.FLY && window.FLY.saved(\(id), \(stored))", completionHandler: nil)
            }
        case "ready":
            // Also sent by a page reloaded after the web content process ended: resend everything it needs.
            sendThermalState()
            sendGameCenterState()
            sendStoreState()
        case "runStarted":
            guard let id = body["runId"] as? String, let mode = body["mode"] as? String,
                  let rating = body["rating"] as? String else { return }
            GameCenter.shared.runStarted(id: id, mode: mode, rating: rating)
        case "runFinished":
            guard let id = body["runId"] as? String, let mode = body["mode"] as? String,
                  let rating = body["rating"] as? String,
                  let metresNumber = body["metres"] as? NSNumber, let seconds = (body["seconds"] as? NSNumber)?.doubleValue,
                  metresNumber.doubleValue.isFinite, metresNumber.doubleValue == metresNumber.doubleValue.rounded(),
                  abs(metresNumber.doubleValue) < 1e7 else { return }
            let achievements = (body["achievements"] as? [Any])?.compactMap { $0 as? String } ?? []
            GameCenter.shared.runFinished(id: id, mode: mode, rating: rating, metres: metresNumber.intValue,
                                          seconds: seconds, achievements: achievements)
        case "gameCenter":
            if body["action"] as? String == "leaderboards" { GameCenter.shared.showLeaderboards() }
        case "store":
            switch body["action"] as? String {
            case "refresh":
                sendStoreState()
                Task { await Store.shared.refresh() }
            case "purchase":
                // Only products this app knows can start a purchase.
                guard let item = (body["product"] as? String).flatMap({ Store.Item(rawValue: $0) }) else { return }
                Task { await Store.shared.purchase(item) }
            case "restore":
                Task { await Store.shared.restore() }
            default:
                break
            }
        default:
            break
        }
    }

    // MARK: Navigation

    // The game is fully local. Anything that tries to leave the bundle opens in Safari instead.
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url else { return decisionHandler(.cancel) }
        if url.isFileURL || url.scheme == "about" { return decisionHandler(.allow) }
        // Links in the bundled policy pages: web pages open in Safari and the contact address opens Mail.
        if url.scheme == "https" || url.scheme == "mailto" { UIApplication.shared.open(url) }
        decisionHandler(.cancel)
    }

    // If the web content process is killed (memory pressure while backgrounded), reload the page.
    // Refresh the injected save first, or the page would restart from the launch snapshot and lose
    // anything saved since, such as a completed unlock.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        Self.installBootScript(in: webView.configuration.userContentController)
        webView.reload()
    }
}

/// WKUserContentController retains its handlers; this wrapper breaks the retain cycle.
private final class WeakScriptMessageHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ target: WKScriptMessageHandler) { self.target = target }
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(userContentController, didReceive: message)
    }
}
