import GameKit
import UIKit

/// Phase 5 §4: optional Game Center distance leaderboards and achievements.
///
/// - Authentication starts at launch. Its sign-in sheet is shown only outside active play
///   (game state other than "run" or "caught"); during a run it waits for the next safe screen.
///   Declining or having no account never blocks play: everything here is fire-and-forget.
/// - The page registers each run with `runStarted` and reports it once with `runFinished` after the
///   local settlement is saved. A result is accepted only for the active registered run, in scored mode,
///   with an allowed rating, a plausible distance for the elapsed time and a run ID not seen before.
/// - Each run is bound to the Game Center player who was signed in when it started. Results of a guest run,
///   or of a run whose player changed before it finished, are dropped, never moved to another account.
/// - Unsent results are queued per player (`teamPlayerID`): the highest unsent metres per board and the
///   pending achievement IDs. The queue is flushed only when that same player is authenticated.
/// - No names are ever sent: only whole metres and achievement completion.
@MainActor
final class GameCenter {
    static let shared = GameCenter()

    /// Leaderboard and achievement IDs use the registered app identifier as their prefix.
    static let prefix = Bundle.main.bundleIdentifier ?? "com.example.FallLineYeti"
    static let ratings: Set<String> = ["blue", "black", "double"]
    static let achievementKeys: Set<String> = ["firstTracks", "hatTrick", "afterDark", "cleanLine"]
    static func leaderboardID(_ rating: String) -> String { "\(prefix).distance.\(rating)" }
    static func achievementID(_ key: String) -> String { "\(prefix).\(key)" }

    /// Top speed is 50 m/s and hot wax multiplies it by 1.3 (65 m/s); allow a small start margin.
    private static let maxMetresPerSecond = 65.0
    private static let metresSlack = 50.0
    /// Riding time can't exceed the wall-clock time since the run was registered (pauses only add to the latter).
    private static let clockSlack: TimeInterval = 5

    /// Called whenever `available` or `authenticated` changes.
    var onChange: (() -> Void)?
    /// The view controller that presents Game Center UI. Set by GameViewController.
    weak var host: UIViewController?

    /// False only when Game Center reports it can't be used by this app (for example, not supported on the
    /// device or the app is not registered for Game Center yet).
    private(set) var available = true
    var authenticated: Bool { GKLocalPlayer.local.isAuthenticated }

    private var started = false
    private var inRun = false
    private var pendingSignIn: UIViewController?
    private var authenticatedPlayerID: String?

    private struct ActiveRun {
        let id: String
        let mode: String
        let rating: String
        let playerID: String?
        let startedAt: Date
    }
    private var activeRun: ActiveRun?
    private var seenRunIDs: [String] = []          // bounded, newest last
    private static let seenRunLimit = 64

    private let queue = PendingQueue()
    private var flushing = false
    private var nextFlush: String?

    private init() {}

    // MARK: Authentication

    /// Call once at launch.
    func start() {
        guard !started else { return }
        started = true
        GKLocalPlayer.local.authenticateHandler = { viewController, error in
            DispatchQueue.main.async {
                MainActor.assumeIsolated {
                    GameCenter.shared.handleAuthentication(viewController, error)
                }
            }
        }
    }

    private func handleAuthentication(_ viewController: UIViewController?, _ error: Error?) {
        if let viewController {
            // Sign-in is needed. Show it now if the player is not mid-run, otherwise wait.
            pendingSignIn = viewController
            presentSignInIfSafe()
            return
        }
        pendingSignIn = nil
        let player = GKLocalPlayer.local
        if player.isAuthenticated {
            available = true
            let id = player.teamPlayerID
            authenticatedPlayerID = id
            GKAccessPoint.shared.isActive = false   // the page shows its own Leaderboards button
            flush(for: id)
        } else {
            authenticatedPlayerID = nil
            if let gkError = error as? GKError,
               gkError.code == .notSupported || gkError.code == .gameUnrecognized {
                available = false
            }
            // Declined, cancelled or offline: play continues without Game Center.
        }
        onChange?()
    }

    /// Tells the service whether the page is in active play, so sign-in UI never covers a run.
    func setGameState(_ state: String) {
        inRun = state == "run" || state == "caught"
        presentSignInIfSafe()
    }

    func presentSignInIfSafe() {
        guard !inRun, let signIn = pendingSignIn, let host,
              host.viewIfLoaded?.window != nil, host.presentedViewController == nil else { return }
        pendingSignIn = nil
        host.present(signIn, animated: true)
    }

    // MARK: Leaderboards UI

    func showLeaderboards() {
        guard !inRun else { return }
        if authenticated {
            GKAccessPoint.shared.trigger(state: .leaderboards) {}
        } else {
            // If a deferred sign-in sheet is waiting, show it; otherwise sign-in lives in Settings.
            presentSignInIfSafe()
        }
    }

    // MARK: Runs

    func runStarted(id: String, mode: String, rating: String) {
        guard !id.isEmpty, id.count <= 128, mode == "scored" || mode == "practice",
              Self.ratings.contains(rating), !seenRunIDs.contains(id) else { return }
        remember(id)
        activeRun = ActiveRun(id: id, mode: mode, rating: rating,
                              playerID: authenticated ? GKLocalPlayer.local.teamPlayerID : nil,
                              startedAt: Date())
    }

    func runFinished(id: String, mode: String, rating: String, metres: Int, seconds: Double, achievements: [String]) {
        guard let run = activeRun, run.id == id else { return }   // unknown, stale or duplicate ID
        activeRun = nil                                             // each run is accepted at most once
        guard run.mode == "scored", mode == "scored", run.rating == rating, Self.ratings.contains(rating),
              seconds.isFinite, seconds > 0, metres >= 0,
              Double(metres) <= seconds * Self.maxMetresPerSecond + Self.metresSlack,
              seconds <= Date().timeIntervalSince(run.startedAt) + Self.clockSlack else { return }

        // Only the player who started the run, still signed in now, can receive it. Guest runs are dropped.
        guard let playerID = run.playerID, authenticated, GKLocalPlayer.local.teamPlayerID == playerID else { return }

        var earned: [String] = []
        for key in Set(achievements) where Self.achievementKeys.contains(key) {
            // Distance achievements must agree with the submitted distance.
            if key == "afterDark" && metres < 2500 { continue }
            if key == "cleanLine" && metres < 1000 { continue }
            earned.append(Self.achievementID(key))
        }
        queue.add(player: playerID, leaderboard: metres > 0 ? Self.leaderboardID(rating) : nil,
                  metres: metres, achievements: earned)
        flush(for: playerID)
    }

    private func remember(_ id: String) {
        seenRunIDs.append(id)
        if seenRunIDs.count > Self.seenRunLimit { seenRunIDs.removeFirst(seenRunIDs.count - Self.seenRunLimit) }
    }

    // MARK: Sending

    /// Sends one player's queue. Requests made while a flush is running are coalesced and run afterwards.
    private func flush(for playerID: String) {
        nextFlush = playerID
        guard !flushing else { return }
        flushing = true
        Task { @MainActor in
            while let player = nextFlush {
                nextFlush = nil
                await sendPending(for: player)
            }
            flushing = false
        }
    }

    private func sendPending(for playerID: String) async {
        let entry = queue.entry(for: playerID)
        for (board, metres) in entry.scores {
            guard isCurrent(playerID) else { return }
            do {
                try await GKLeaderboard.submitScore(metres, context: 0, player: GKLocalPlayer.local, leaderboardIDs: [board])
                guard isCurrent(playerID) else { return }
                queue.removeScore(player: playerID, leaderboard: board, upTo: metres)
            } catch {
                return   // offline or not configured: keep it for the next authentication
            }
        }
        if !entry.achievements.isEmpty {
            guard isCurrent(playerID) else { return }
            let reports = entry.achievements.map { id -> GKAchievement in
                let achievement = GKAchievement(identifier: id)
                achievement.percentComplete = 100
                achievement.showsCompletionBanner = true
                return achievement
            }
            do {
                try await GKAchievement.report(reports)
                guard isCurrent(playerID) else { return }
                queue.removeAchievements(player: playerID, ids: entry.achievements)
            } catch {
                return
            }
        }
    }

    private func isCurrent(_ playerID: String) -> Bool {
        authenticated && GKLocalPlayer.local.teamPlayerID == playerID && authenticatedPlayerID == playerID
    }
}

/// Unsent Game Center results per player, persisted in UserDefaults:
/// `{ teamPlayerID: { "scores": { leaderboardID: metres }, "achievements": [achievementID] } }`.
private final class PendingQueue {
    private static let key = "fall-line-yeti.gamecenter.pending"

    struct Entry {
        var scores: [String: Int] = [:]
        var achievements: [String] = []
    }

    private var all: [String: Entry] = [:]

    init() {
        guard let stored = UserDefaults.standard.dictionary(forKey: Self.key) else { return }
        for (player, value) in stored {
            guard let dict = value as? [String: Any] else { continue }
            var entry = Entry()
            if let scores = dict["scores"] as? [String: Any] {
                for (board, metres) in scores { if let m = (metres as? NSNumber)?.intValue { entry.scores[board] = m } }
            }
            entry.achievements = (dict["achievements"] as? [String]) ?? []
            all[player] = entry
        }
    }

    func entry(for player: String) -> Entry { all[player] ?? Entry() }

    func add(player: String, leaderboard: String?, metres: Int, achievements: [String]) {
        var entry = all[player] ?? Entry()
        if let leaderboard { entry.scores[leaderboard] = max(entry.scores[leaderboard] ?? 0, metres) }
        for id in achievements where !entry.achievements.contains(id) { entry.achievements.append(id) }
        all[player] = entry
        save()
    }

    /// Removes a sent score unless a higher one was queued while it was in flight.
    func removeScore(player: String, leaderboard: String, upTo metres: Int) {
        guard var entry = all[player], let queued = entry.scores[leaderboard], queued <= metres else { return }
        entry.scores[leaderboard] = nil
        all[player] = entry
        save()
    }

    func removeAchievements(player: String, ids: [String]) {
        guard var entry = all[player] else { return }
        entry.achievements.removeAll { ids.contains($0) }
        all[player] = entry
        save()
    }

    private func save() {
        all = all.filter { !$0.value.scores.isEmpty || !$0.value.achievements.isEmpty }
        let plist = all.mapValues { entry -> [String: Any] in
            ["scores": entry.scores, "achievements": entry.achievements]
        }
        UserDefaults.standard.set(plist, forKey: Self.key)
    }
}
