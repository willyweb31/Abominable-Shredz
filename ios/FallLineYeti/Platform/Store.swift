import StoreKit
import UIKit

/// Phase 6 §3: the one optional purchase, the First Chair Pack (a non-consumable), with StoreKit 2.
///
/// - StoreKit is the source of truth. Access is granted only from a `.verified` transaction for the
///   expected product ID, through one idempotent `deliver` path shared by direct purchases, `Transaction.updates`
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

    static let productID = "\(Bundle.main.bundleIdentifier ?? "com.example.FallLineYeti").firstchair.v1"

    enum Status: String {
        case idle, loading, purchasing, pending, cancelled, failed, purchased, restored, noPurchases, restoreFailed, revoked
    }

    /// Called whenever anything the page shows changes.
    var onChange: (() -> Void)?
    /// Supplies the scene used to present the purchase sheet. Set by GameViewController.
    weak var host: UIViewController?

    private(set) var product: Product?
    private(set) var owned: Bool
    private(set) var status: Status = .idle
    private(set) var message: String?

    /// The device can make payments (no Screen Time purchase restriction).
    var available: Bool { AppStore.canMakePayments }
    /// The localized price from the store, or nil if the product has not loaded. Never a fabricated price.
    var price: String? { product?.displayPrice }

    private static let ownedKey = "fall-line-yeti.store.verifiedOwned"
    private var updatesTask: Task<Void, Never>?
    private var started = false
    private var purchasing = false
    private var restoring = false
    private var loading = false
    private var deliveredTransactions: Set<UInt64> = []

    private init() {
        owned = UserDefaults.standard.bool(forKey: Self.ownedKey)
    }

    /// Call once at launch: listen for transactions made elsewhere (Ask to Buy approvals, other devices,
    /// refunds, interrupted deliveries) before anything else, then load the product and entitlements.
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

    /// Reloads the product if needed and re-reads entitlements. Never contacts the App Store account sheet.
    func refresh() async {
        guard !loading else { return }
        loading = true
        defer { loading = false }
        let showLoading = product == nil && !purchasing && !restoring
        if showLoading { set(.loading) }
        let reachable = await loadProduct()
        await refreshEntitlements(storeReachable: reachable)
        if status == .loading { set(.idle) }
        onChange?()
    }

    func purchase() async {
        guard !purchasing, !restoring else { return }          // one purchase flow at a time
        if owned { set(.purchased); return }
        if product == nil { _ = await loadProduct() }
        guard let product else {
            set(.failed, "The store isn't available right now. Try again later.")
            return
        }
        guard AppStore.canMakePayments else {
            set(.failed, "Purchases are turned off on this device.")
            return
        }
        purchasing = true
        defer { purchasing = false }
        set(.purchasing)
        do {
            let result: Product.PurchaseResult
            if let scene = host?.view.window?.windowScene {
                result = try await product.purchase(confirmIn: scene)
            } else {
                set(.failed, "The purchase sheet couldn't open. Try again.")
                return
            }
            switch result {
            case .success(let verification):
                if await deliver(verification, fromPurchase: true) == false {
                    set(.failed, "The purchase couldn't be verified. You have not been charged twice; try Restore Purchases.")
                }
            case .userCancelled:
                set(.cancelled)
            case .pending:
                set(.pending, "Waiting for approval.")
            @unknown default:
                set(.failed, "The purchase didn't finish. Try again.")
            }
        } catch StoreKitError.userCancelled {
            set(.cancelled)
        } catch {
            set(.failed, "The purchase didn't go through. Check your connection and try again.")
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
        if product == nil { _ = await loadProduct() }
        await refreshEntitlements(storeReachable: true)
        if owned {
            set(.restored)
        } else if status != .revoked {
            set(.noPurchases, "No First Chair Pack purchase was found for this Apple Account.")
        }
    }

    // MARK: Delivery

    /// The single delivery path. Returns true when the transaction was verified for our product.
    /// Receiving the same transaction more than once grants the same access once.
    @discardableResult
    private func deliver(_ result: VerificationResult<Transaction>, fromPurchase: Bool) async -> Bool {
        guard case .verified(let transaction) = result else { return false }   // never unlock unverified content
        guard transaction.productID == Self.productID else { return false }    // ignore unknown products
        let firstTime = deliveredTransactions.insert(transaction.id).inserted

        if transaction.revocationDate != nil {
            setOwned(false)
            if firstTime { set(.revoked, "The First Chair Pack purchase was refunded or revoked.") }
        } else {
            setOwned(true)
            if firstTime || fromPurchase { set(.purchased) }
        }
        await transaction.finish()   // after the entitlement is recorded and the page told
        return true
    }

    /// Reads current entitlements. Access is removed only on evidence: a verified revocation, or no entitlement
    /// while the store is known to be reachable (for example, a different Apple Account). Offline, the cached
    /// verified ownership stands.
    private func refreshEntitlements(storeReachable: Bool) async {
        var entitled = false
        for await result in Transaction.currentEntitlements {
            guard case .verified(let transaction) = result, transaction.productID == Self.productID else { continue }
            if transaction.revocationDate == nil { entitled = true }
        }
        if entitled {
            setOwned(true)
            return
        }
        if let latest = await Transaction.latest(for: Self.productID),
           case .verified(let transaction) = latest, transaction.revocationDate != nil {
            if owned { set(.revoked, "The First Chair Pack purchase was refunded or revoked.") }
            setOwned(false)
            return
        }
        if storeReachable { setOwned(false) }
    }

    /// Returns false if the request failed (offline or store unreachable).
    private func loadProduct() async -> Bool {
        do {
            product = try await Product.products(for: [Self.productID]).first
            return true
        } catch {
            return false
        }
    }

    // MARK: State

    private func setOwned(_ value: Bool) {
        guard owned != value || UserDefaults.standard.bool(forKey: Self.ownedKey) != value else { return }
        owned = value
        UserDefaults.standard.set(value, forKey: Self.ownedKey)
        onChange?()
    }

    private func set(_ status: Status, _ message: String? = nil) {
        self.status = status
        self.message = message
        onChange?()
    }
}
