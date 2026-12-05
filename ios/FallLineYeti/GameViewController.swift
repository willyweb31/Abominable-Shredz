import UIKit
import WebKit

/// Hosts the bundled web game (web/index.html) full screen in a WKWebView and bridges it to iOS:
/// haptics, saved state in UserDefaults, run-state-aware system UI, lifecycle pause and thermal state.
///
/// JavaScript talks to this class with `window.webkit.messageHandlers.fly.postMessage({type, ...})`:
///   - `{type: "haptic", kind: "light" | "medium" | "heavy" | "success"}`
///   - `{type: "state", state: "menu" | "custom" | "run" | "pause" | "caught" | "over"}`
///   - `{type: "save", json: "<JSON string>"}`
///   - `{type: "ready"}`
/// Swift calls back into the page through `window.FLY.pause()` and `window.FLY.thermal(level)`.
final class GameViewController: UIViewController, WKScriptMessageHandler, WKNavigationDelegate {
    private var webView: WKWebView!
    private let haptics = Haptics()
    private var gameState = "menu"
    private var thermalObserver: NSObjectProtocol?

    private var inRun: Bool { gameState == "run" || gameState == "caught" }

    override func loadView() {
        let contentController = WKUserContentController()
        contentController.add(WeakScriptMessageHandler(self), name: "fly")

        // Hand the saved state to the page before its script runs, so it never touches localStorage on device.
        var boot = "window.__FLY_SAVED = \(Persistence.loadJSON() ?? "null");"
        #if DEBUG
        boot += "window.__FLY_DEBUG = true;"
        #endif
        contentController.addUserScript(WKUserScript(source: boot, injectionTime: .atDocumentStart, forMainFrameOnly: true))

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

    override func viewDidLoad() {
        super.viewDidLoad()
        guard let page = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "web") else {
            assertionFailure("web/index.html is missing from the app bundle")
            return
        }
        webView.loadFileURL(page, allowingReadAccessTo: page.deletingLastPathComponent())

        thermalObserver = NotificationCenter.default.addObserver(
            forName: ProcessInfo.thermalStateDidChangeNotification, object: nil, queue: .main
        ) { [weak self] _ in
            MainActor.assumeIsolated { self?.sendThermalState() }
        }
    }

    deinit {
        if let thermalObserver { NotificationCenter.default.removeObserver(thermalObserver) }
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

    // MARK: Messages from the page

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        switch type {
        case "haptic":
            haptics.play(body["kind"] as? String ?? "")
        case "state":
            gameState = body["state"] as? String ?? "menu"
            setNeedsUpdateOfHomeIndicatorAutoHidden()
            setNeedsUpdateOfScreenEdgesDeferringSystemGestures()
            if inRun { haptics.prepare() }
        case "save":
            if let json = body["json"] as? String { Persistence.saveJSON(json) }
        case "ready":
            sendThermalState()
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
        UIApplication.shared.open(url)
        decisionHandler(.cancel)
    }

    // If the web content process is killed (memory pressure while backgrounded), reload the page.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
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
