# Abominable Snowboarder · Phase 6

**Monetization and App Store release** · Draft · December 14, 2026

Release a free game that players can enjoy all the way to Night Mountain. Offer one permanent cosmetic collection to players who want more ways to customize their characters. Keep the purchase optional, easy to understand and easy to restore.

Begin after the [Phase 5 beta](PHASE_5_SPEC.md). The product, price, storefronts and release date are decisions for the owner. This draft proposes a launch configuration and a fallback if the store needs more work.

## 1. What ships in 1.0

| Offer | Player receives | Proposed terms |
|---|---|---|
| Free download | Every trail rating, all six mountain sections, practice, tricks, combos, the chase, Game Center and the existing customizer | No ads, required purchase, daily limits or paid continues. Offline riding stays available. |
| Earned cosmetics | All six [Phase 3 unlocks](PHASE_3_SPEC.md), from Switchback to Summit crown | Keep the tested flake prices. Purchases with real money never reduce the value of saved flakes. |
| **First Chair Pack** | A sunrise board graphic, a striped racing jacket and a matching pom hat for the yeti | One non-consumable StoreKit purchase. Test **US$1.99** as the US price. Show the localized price returned by the store. |

The pack adds three distinct options. Keep the player's existing jacket color as the base for the racing stripes. The pack changes no collision shapes, speed, traction, trick timing, damage, flake payouts, combo scores or leaderboard eligibility.

**Why start here?** A player can see all three items before buying. Permanent gear fits the current customizer and can be restored through StoreKit. Selling flake balances would also require reliable accounting for purchases, spending, refunds and device changes. There is little reason to sell “Remove ads” while the game has no forced ads.

## 2. Store experience

1. **Discover** · Add the pack inside **Customize**, below the free and earned choices. Keep **Drop in**, **Run it back** and the tutorial free of purchase prompts. Mark paid options with the pack name so a player never mistakes a cash price for a flake price.
2. **Preview** · Let players rotate between the rider and yeti previews, see exactly which three pieces are included and dismiss without changing the saved outfit. Provide **Buy First Chair Pack** with the localized price and **Restore Purchases**.
3. **Confirm** · A deliberate tap opens the native purchase sheet. Disable repeated taps while it is active. Cancellation returns to the same preview. Pending approval shows **Waiting for approval** and leaves normal riding available.
4. **Deliver** · On verified ownership, replace the purchase button with **Equip set**. Players can equip each item separately, mix it with earned gear and reset their outfit without losing ownership. Avoid changing an active run if approval arrives mid-descent.
5. **Recover** · On reinstall or a second device, refresh ownership automatically. If the store is unavailable, keep already verified access where available and offer retry. Clearly explain that restoring the pack does not restore locally saved flakes, scores or earned cosmetics.

The browser keeps the free and earned catalog. Hide checkout and unsupported native actions there. If the paid option is unavailable on iPhone, the rest of Customize and the game must still work.

## 3. Native purchase contract

Use a proposed product ID ending in `firstchair.v1` under the final app identifier. Configure it as a non-consumable with localized name, description, price, availability, tax category, review image and review notes. Confirm the Paid Apps Agreement, tax and banking setup with the account holder before offering it for sale.

| Component | Responsibility |
|---|---|
| New `Platform/Store.swift` | Start a `Transaction.updates` listener at launch. Read `Transaction.currentEntitlements`, load StoreKit products and handle the direct purchase result. Verify the transaction and expected product before granting access. Finish after delivery. |
| [GameViewController.swift](ios/FallLineYeti/GameViewController.swift) | Accept only known store actions and product IDs from the bundled main page. Return availability, localized price, request status and verified ownership. Resend current state when a reloaded page is ready. |
| [web/index.html](web/index.html) | Render preview, pending, owned, unavailable and retry states. Combine free options, flake unlocks and verified pack access when filtering Customize, Randomize and equipped looks. Keep paid ownership out of the local `owned` array. |
| [Persistence.swift](ios/FallLineYeti/Platform/Persistence.swift) | Continue saving the wallet, earned items and outfit preferences. A saved cosmetic ID alone cannot grant the pack. Keep saved preferences intact while ownership is loading. |

Handle immediate success and later transaction updates through the same delivery function. Receiving the same transaction twice grants the same entitlement once. Never unlock unverified content. Reconcile revocations and refunds, remove confirmed revoked access and substitute a free look at the next safe screen. A failed network request alone cannot revoke ownership.

Use `AppStore.sync()` only after the player requests **Restore Purchases**. Refresh entitlements and show a clear result for restored access, no matching purchases or a temporary error. Keep restore accessible even when product pricing fails to load.

### Purchase tests

Run local StoreKit tests first, then repeat with the configured product on a device through sandbox and TestFlight. Use test transactions throughout beta.

| Scenario | Must happen |
|---|---|
| Buy, double-tap, replay the delivery callback | One purchase flow, three unlocked options, zero change to wallet or scores. |
| Cancel, decline, pending approval, verification failure | No premature unlock or permanent spinner. A later verified approval grants access without a second payment. |
| Kill the web process during checkout, then relaunch | Native ownership repopulates the new page. Unfinished delivery can resume safely. |
| Reinstall, restore, change account, refund | Match the active account's verified access. Never transfer another player's entitlement through the saved outfit. |
| Offline, product missing, restore unavailable | Preserve local play, earned unlocks and the ability to retry. Never display a fabricated price. |
| Paid and earned items equipped together | No clipping in preview, jump, 360, close chase or capture. No performance regression on the Phase 5 route. |

## 4. Prepare the App Store submission

### What the product page should show

Use **Abominable Snowboarder** if available. Proposed subtitle **Outrun the yeti**. Show real portrait gameplay from the release candidate. The existing 1024 × 1024 icon has no alpha channel. Review the artwork at Home Screen size and confirm the final title matches.

| Order | Screenshot | What a new player should understand |
|---|---|---|
| 1 | The yeti reaching toward the rider in Pine Forest | A chase drives every run. |
| 2 | A 360 off a marked ramp with the combo visible | Clean landings improve the score. |
| 3 | A turn through Frozen Canyon | The route changes as the rider descends. |
| 4 | Rider and yeti customization with earned items | Flakes unlock new looks. Identify any paid items shown. |
| 5 | Night Mountain under the northern lights | There is a destination worth reaching. |

Capture the required iPhone sizes using [Apple's screenshot specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications). Exclude the debug HUD and development controls. Keep the first screenshot focused on the rider and yeti.

### Submission checklist

- [ ] Verify the app record, signing identity, build, deployment target, current SDK requirements, category, description, keywords, copyright, availability, support URL and reviewer contact. Validate the Release archive and repeat the offline launch check.
- [ ] Publish an accessible privacy policy and link it in the app and App Store Connect. Explain local storage, optional Game Center, StoreKit, data retention and contact options. Review actual data flows and the archived privacy manifest report before answering App Privacy questions.
- [ ] Complete the age-rating questionnaire for the shipped features and review the resulting regional ratings. Confirm content rights, third-party notices and export compliance against the final build, including the existing encryption declaration.
- [ ] Keep advertising and third-party analytics SDKs out of the launch build. Check whether any included service performs tracking. Apply Apple's tracking permission rules to actual behavior and keep gameplay available if permission is declined.
- [ ] End beta score submissions, remove Game Center leaderboard test data and attach the first leaderboards and achievements to the app version for review.
- [ ] If selling the pack, attach the first non-consumable to the new app version and confirm its review screenshot and product details. Exercise the exact purchase and restore paths described below.
- [ ] Choose manual release. Confirm the approved build, territories, product availability, support page and owner-selected launch date before releasing.

### Reviewer notes for the proposed paid build

> Tap Drop in to start. The first session offers practice or a direct run. Slide to steer, flick up to jump and flick down to tuck. Ride a marked ramp and flick sideways in the air to spin. The full mountain is playable offline without an account. Leaderboards use Game Center. Open Customize and select First Chair Pack to preview the three optional cosmetics, purchase them or restore a prior purchase. The pack offers no gameplay advantage. Flakes are earned by riding.

Recheck these directions against the final labels. If checkout, restore or verified ownership fails, remove the paid catalog and checkout from a new free build, update the screenshots and notes, repeat the beta checks and submit the free version. Do not leave a broken store in the app.

## 5. Launch and follow-up

**Launch day** · Check a fresh public install, offline play, a scored run, a flake unlock, Game Center access, displayed storefront pricing and the support link. Review crash reports and purchase-related support requests daily for the first week. Investigate lost progress, repeat charges, missing entitlements and launch crashes first. If necessary, pause new sales while preserving restoration for owners.

**After the first week** · Compare crashes, repeat sessions, store conversion and player comments with the beta. Use available App Store Connect reports and voluntary feedback. Small samples are directional. If players struggle to land a trick or buy Switchback, fix that experience before increasing prices or adding more offers.

### Later options from the original roadmap

| Experiment | Conditions for reconsidering it |
|---|---|
| Rewarded video for extra flakes | Only after the core economy has been tested. Offer a voluntary results-screen action once per settled run. Credit the wallet once on verified completion, leave the submitted score unchanged and preserve instant replay when offline or canceled. Review ad suitability, reporting, consent and SDK disclosures first. |
| One rewarded continue | Test separately. End and submit the original run once. Treat further play as assisted and exclude it from leaderboards, achievements and repeat settlement of the original rewards. |
| Flake packs | Require a durable transaction ledger and a tested recovery and refund policy. Purchased currency must never expire. Consumables do not appear in StoreKit's current entitlements, so pack restoration cannot recover a spent balance. |

### Apple references

- [Configure purchases](https://developer.apple.com/help/app-store-connect/configure-in-app-purchase-settings/overview-for-configuring-in-app-purchases) and [submit the first purchase](https://developer.apple.com/help/app-store-connect/manage-submissions-to-app-review/submit-an-in-app-purchase)
- [Transaction updates](https://developer.apple.com/documentation/storekit/transaction/updates), [current entitlements](https://developer.apple.com/documentation/storekit/transaction/currententitlements), [restore](https://developer.apple.com/documentation/storekit/appstore/sync%28%29) and [sandbox testing](https://developer.apple.com/documentation/storekit/testing-in-app-purchases-with-sandbox)
- [Review guidelines](https://developer.apple.com/app-store/review/guidelines/), [App Privacy details](https://developer.apple.com/help/app-store-connect/manage-app-information/manage-app-privacy/), [tracking and SDKs](https://developer.apple.com/support/user-privacy-and-data-use/) and [age ratings](https://developer.apple.com/help/app-store-connect/manage-app-information/set-an-app-age-rating)
- [Submit Game Center components](https://developer.apple.com/help/app-store-connect/manage-submissions-to-app-review/submit-game-center-components/), [submit the game](https://developer.apple.com/help/app-store-connect/manage-submissions-to-app-review/submit-an-app/) and [select the release option](https://developer.apple.com/help/app-store-connect/manage-your-apps-availability/select-an-app-store-version-release-option/)
