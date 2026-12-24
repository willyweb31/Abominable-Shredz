import StoreKit
import UIKit

/// Phase 6 §3: the optional cosmetic purchases (all non-consumables), with StoreKit 2. See `Item`.
///
/// - StoreKit is the source of truth. Access is granted only from a `.verified` transaction for the
///   known product ID, through one idempotent `deliver` path shared by direct purchases, `Transaction.updates`
///   and `Transaction.currentEntitlements`. Transactions are finished after delivery.
/// - A verified transaction with a `revocationDate` (refund, revoked Family Sharing) removes access.
/// - The last verified ownership is cached in UserDefaults only to keep access while the store can't be reached.
///   The cache is written `true` only after this device has seen a verified entitlement, so it can never be the
///   source of a new grant, and a network failure alone never revokes access.
/// - Restore (`AppStore.sync()`) runs only when the player asks for it.
/// - Saved cosmetic IDs in the page's save never grant anything: the page asks this class for ownership.
@MainActor
final class Store {
    static let shared = Store()

    /// Everything for sale. The raw value is the page's name for it (`PACKS` in web/index.html) and must never change.
    enum Item: String, CaseIterable {
        case firstchair, jacked, husky, outlaw, rockstar, captain

        var productID: String { "\(Bundle.main.bundleIdentifier ?? "com.example.FallLineYeti").\(rawValue).v1" }
        var name: String {
            switch self {
            case .firstchair: return "First Chair Pack"
            case .jacked: return "Jacked Pack"
            case .husky: return "Husky"
            case .outlaw: return "The Outlaw"
            case .rockstar: return "Rockstar"
            case .captain: return "Captain Shred"
            }
        }
        /// The First Chair Pack keeps its original key.
        var ownedKey: String { "fall-line-yeti.store.verifiedOwned" + (self == .firstchair ? "" : ".\(rawValue)") }

        init?(productID: String) {
            guard let item = Self.allCases.first(where: { $0.productID == productID }) else { return nil }
            self = item
        }
    }

    enum Status: String {
        case idle, loading, purchasing, pending, cancelled, failed, purchased, restored, noPurchases, restoreFailed, revoked
    }

    /// Called whenever anything the page shows changes.
    var onChange: (() -> Void)?
    /// Supplies the scene used to present the purchase sheet. Set by GameViewController.
    weak var host: UIViewController?

    private(set) var products: [Item: Product] = [:]
    private(set) var owned: Set<Item>
    /// Purchases waiting for approval (Ask to Buy), until they are delivered or the app relaunches.
    private(set) var pending: Set<Item> = []
    /// The item `status` is about, or nil when it is about the whole store (loading, restore).
    private(set) var active: Item?
    private(set) var status: Status = .idle
    private(set) var message: String?

    /// The device can make payments (no Screen Time purchase restriction).
    var available: Bool { AppStore.canMakePayments }
    /// The localized price from the store, or nil if the product has not loaded. Never a fabricated price.
    func price(_ item: Item) -> String? { products[item]?.displayPrice }

    private var updatesTask: Task<Void, Never>?
    private var started = false
    private var purchasing = false
    private var restoring = false
    private var loading = false
    private var deliveredTransactions: Set<UInt64> = []

    private init() {
        owned = Set(Item.allCases.filter { UserDefaults.standard.bool(forKey: $0.ownedKey) })
    }

    /// Call once at launch: listen for transactions made elsewhere (Ask to Buy approvals, other devices,
    /// refunds, interrupted deliveries) before anything else, then load the products and entitlements.
    func start() {
        guard !started else { return }
        started = true
        updatesTask = Task { @MainActor [weak self] in
            for await update in Transaction.updates {
                await self?.deliver(update, fromPurchase: false)
            }
        }
        Task { await refresh() }
    }

    // MARK: Page actions

    /// Reloads the products if needed and re-reads entitlements. Never contacts the App Store account sheet.
    func refresh() async {
        guard !loading else { return }
        loading = true
        defer { loading = false }
        let showLoading = products.count < Item.allCases.count && !purchasing && !restoring
        if showLoading { set(.loading) }
        let reachable = await loadProducts()
        await refreshEntitlements(storeReachable: reachable)
        if status == .loading { set(.idle) }
        onChange?()
    }

    func purchase(_ item: Item) async {
        guard !purchasing, !restoring else { return }          // one purchase flow at a time
        purchasing = true
        defer { purchasing = false }
        if owned.contains(item) { set(.purchased, for: item); return }
        if products[item] == nil { _ = await loadProducts() }
        guard let product = products[item] else {
            set(.failed, "The store isn't available right now. Try again later.", for: item)
            return
        }
        guard AppStore.canMakePayments else {
            set(.failed, "Purchases are turned off on this device.", for: item)
            return
        }
        set(.purchasing, for: item)
        do {
            let result: Product.PurchaseResult
            if let scene = host?.view.window?.windowScene {
                result = try await product.purchase(confirmIn: scene)
            } else {
                set(.failed, "The purchase sheet couldn't open. Try again.", for: item)
                return
            }
            switch result {
            case .success(let verification):
                if await deliver(verification, fromPurchase: true) == false {
                    set(.failed, "The purchase couldn't be verified. You have not been charged twice; try Restore Purchases.", for: item)
                }
            case .userCancelled:
                set(.cancelled, for: item)
            case .pending:
                pending.insert(item)
                set(.pending, "Waiting for approval.", for: item)
            @unknown default:
                set(.failed, "The purchase didn't finish. Try again.", for: item)
            }
        } catch StoreKitError.userCancelled {
            set(.cancelled, for: item)
        } catch {
            set(.failed, "The purchase didn't go through. Check your connection and try again.", for: item)
        }
    }

    func restore() async {
        guard !restoring, !purchasing else { return }
        restoring = true
        defer { restoring = false }
        set(.loading)
        do {
            try await AppStore.sync()
        } catch StoreKitError.userCancelled {
            set(.cancelled)
            return
        } catch {
            // Keep whatever verified access this device already has.
            set(.restoreFailed, "Couldn't reach the App Store. Try again later.")
            return
        }
        if products.count < Item.allCases.count { _ = await loadProducts() }
        await refreshEntitlements(storeReachable: true)
        if !owned.isEmpty {
            set(.restored)
        } else if status != .revoked {
            set(.noPurchases, "No purchases were found for this Apple Account.")
        }
    }

    // MARK: Delivery

    /// The single delivery path. Returns true when the transaction was verified for one of our products.
    /// Receiving the same transaction more than once grants the same access once.
    @discardableResult
    private func deliver(_ result: VerificationResult<Transaction>, fromPurchase: Bool) async -> Bool {
        guard case .verified(let transaction) = result else { return false }   // never unlock unverified content
        guard let item = Item(productID: transaction.productID) else { return false }   // ignore unknown products
        let firstTime = deliveredTransactions.insert(transaction.id).inserted

        pending.remove(item)
        if transaction.revocationDate != nil {
            setOwned(item, false)
            if firstTime { set(.revoked, "The \(item.name) purchase was refunded or revoked.", for: item) }
        } else {
            setOwned(item, true)
            // A delivery from elsewhere must not replace the state of a purchase that is on screen.
            if fromPurchase || (firstTime && !purchasing) { set(.purchased, for: item) } else { onChange?() }
        }
        await transaction.finish()   // after the entitlement is recorded and the page told
        return true
    }

    /// Reads current entitlements. Access is removed only on evidence: a verified revocation, or no entitlement
    /// while the store is known to be reachable (for example, a different Apple Account). Offline, the cached
    /// verified ownership stands.
    private func refreshEntitlements(storeReachable: Bool) async {
        var entitled: Set<Item> = []
        for await result in Transaction.currentEntitlements {
            guard case .verified(let transaction) = result, let item = Item(productID: transaction.productID) else { continue }
            if transaction.revocationDate == nil { entitled.insert(item) }
        }
        for item in Item.allCases {
            if entitled.contains(item) {
                setOwned(item, true)
            } else if let latest = await Transaction.latest(for: item.productID),
                      case .verified(let transaction) = latest, transaction.revocationDate != nil {
                if owned.contains(item) { set(.revoked, "The \(item.name) purchase was refunded or revoked.", for: item) }
                setOwned(item, false)
            } else if storeReachable {
                setOwned(item, false)
            }
        }
    }

    /// Returns false if the request failed (offline or store unreachable). A product the store doesn't know yet
    /// is simply missing, and the page shows it as unavailable.
    private func loadProducts() async -> Bool {
        do {
            for product in try await Product.products(for: Item.allCases.map(\.productID)) {
                if let item = Item(productID: product.id) { products[item] = product }
            }
            return true
        } catch {
            return false
        }
    }

    // MARK: State

    private func setOwned(_ item: Item, _ value: Bool) {
        guard owned.contains(item) != value || UserDefaults.standard.bool(forKey: item.ownedKey) != value else { return }
        if value { owned.insert(item) } else { owned.remove(item) }
        UserDefaults.standard.set(value, forKey: item.ownedKey)
        onChange?()
    }

    private func set(_ status: Status, _ message: String? = nil, for item: Item? = nil) {
        self.status = status
        self.message = message
        active = item
        onChange?()
    }
}
