# Abominable Snowboarder · Phase 5

**iPhone performance, Game Center and TestFlight** · Draft · December 14, 2026

The outcome is a signed beta that someone can install, learn and play without help. A dropped connection must never cost a rider their run, flakes or outfit. Test the game on real phones before adding any paid features.

Start measuring the current build now. Repeat the same routes after [progression](PHASE_3_SPEC.md) and [the new mountain](PHASE_4_SPEC.md) are playable. All numbers below are proposed release targets. The current scene tests use a stub renderer and provide no device performance results.

## 1. Prepare a device build

| Area | Current project | Work for the beta |
|---|---|---|
| Identity | The app displays **Abominable Snowboarder** (renamed from Fall Line Yeti on December 16, 2026). | Use **Abominable Snowboarder** consistently, subject to name availability. Confirm the developer account, permanent bundle ID and app record before distribution. |
| Signing | Both configurations in the [Xcode project](ios/FallLineYeti.xcodeproj/project.pbxproj) use `com.example.FallLineYeti` and an empty team. | Set the team and registered identifier for both builds. Keep automatic signing. Add Game Center capability and verify the signed entitlement. |
| Targets | Portrait iPhone, iOS 17.0 minimum, version 1.0, build 1. | Retain the deployment target for testing. Increment the build number on each upload. Record the commit, build number, Xcode version and SDK in the beta notes. |
| Offline resources | Xcode copies the [web folder](web/index.html) into the app. | Compare the archive with the source. Verify Three.js, scenery, progression files and notices load in airplane mode. Keep development shortcuts and the debug overlay out of Release. |
| Privacy | [Persistence.swift](ios/FallLineYeti/Platform/Persistence.swift) uses app-local `UserDefaults`. The repository has no app privacy manifest yet. | Add `PrivacyInfo.xcprivacy` to the app target. Check the app-only defaults reason `CA92.1` against actual usage. Inspect the archived privacy report and review any other required reasons. |

Use an upload-compatible toolchain. Apple currently specifies Xcode 26 or later with the iOS 26 SDK or later for iOS uploads and has announced an iOS 27 SDK minimum starting April 2027. Recheck the [current upload requirements](https://developer.apple.com/support/upcoming-requirements/requirement-20260428a/) and [announced changes](https://developer.apple.com/app-store/submitting/) on the upload date. The SDK used to build the app and the oldest supported phone OS are separate settings.

## 2. Measure the game players actually see

In [web/index.html](web/index.html), `frame` currently caps elapsed time at 34 ms and passes that value to `debugHud`. A 100 ms stall contributes just 34 ms to its FPS calculation. Keep the cap for simulation. Record the raw interval between animation callbacks separately, exclude deliberate pauses and reset the measurement on resume. Use Instruments to check actual screen presentation, CPU, GPU, memory and energy alongside those intervals.

### Device matrix

| Device | Session | What to inspect |
|---|---|---|
| Small iPhone, ideally SE 3 | Fresh install, tutorial, five short runs, unlock, relaunch | Bottom-edge touches, swatches, results, warning text and board tips at narrow width. Include iOS 17 hardware if available. |
| iPhone 12 | Three 10-minute sessions at consistent brightness, off charger, starting cool | Frame pacing, heat, memory and battery change. Include the forest transition, gusts, close pursuit, night scenery and repeated restarts. |
| Recent Pro Max with ProMotion | Repeat the same route, then play with Reduce Motion and Low Power Mode | Dynamic Island clearance, one-thumb reach, animation timing, thermal fallback and gesture recognition. |

Use a fixed course seed and recorded controls for comparable performance passes. Follow with unassisted play. Keep assisted replays out of saved progression and Game Center. Log device, OS, power mode, build and seed with every trace.

### Proposed acceptance targets

- **iPhone 12** · Aim for 60 FPS. In each normal-power session, average at least 58 rendered frames per second during active riding, keep the 95th percentile frame interval at or below 20 ms and fewer than 1% above 33.4 ms. Investigate any repeatable hitch above 100 ms.
- **Thermals** · Confirm the existing serious-thermal response caps pixel ratio at 1.25, cuts snowfall from 240 to 80 and reduces spray. Preserve warning visibility and controls. Note the time of any thermal escalation and compare the first and last two minutes. A recurring slowdown requires another pass.
- **Memory** · After warm-up, run 20 cycles of riding, capture, customization and restart. Pools should stabilize. Investigate growing retained meshes, textures, listeners or repeated WebKit reloads.
- **High refresh** · Treat 120 FPS as an optional improvement on capable phones. Compare jump duration, spin rewards, steering and attack timing at 60 and 120 Hz. Keep the stable 60 FPS path if the higher rate causes sustained heat or uneven pacing.

If the baseline misses, first remove main-thread work at section transitions, pool any remaining temporary objects, then reduce decorative density or render resolution. Repeat the same trace after each change. Revisit a native renderer only if measured results still miss the target.

## 3. Protect the run and the wallet

1. Interrupt a jump, tutorial hold, combo and yeti warning with a lock, call or app switch. Check that [SceneDelegate](ios/FallLineYeti/SceneDelegate.swift) pauses immediately. Resume only after **Keep riding**. No stale finger movement or attack timer should carry through the interruption.
2. Check silent mode, headphones, background music, saved mute, jump feedback and shield feedback. A muted player must be able to read every attack. Test both motion settings, VoiceOver menu labels and the bottom 20-point gesture exclusion.
3. Terminate the WebKit content process after an acknowledged unlock and after a run payout. [GameViewController](ios/FallLineYeti/GameViewController.swift) must reload the newest confirmed save. An interrupted unfinished run can be lost. A confirmed debit, unlock or payout must survive exactly once.
4. Upgrade from pre-progression and Phase 3 saves. Confirm best scores, difficulty, names, mute, wallet and equipped looks. Test a malformed optional field without erasing unrelated progress.

## 4. Let friends compete on distance

Keep **Best score** on the device for tricks and flakes. Add **Best distance** for each difficulty and three classic Game Center leaderboards. Each board displays the player's longest eligible run in whole metres, highest first. A shorter run with a bigger combo can improve the local score without replacing the distance record.

| Proposed identifier suffix | Board | Submission |
|---|---|---|
| `distance.blue` | Blue Square | Best whole metres on Blue |
| `distance.black` | Black Diamond | Best whole metres on Black |
| `distance.double` | Double Black | Best whole metres on Double Black |

Use the registered app identifier as the prefix. Test the distinction with two runs on the same trail. The [Phase 3 example](PHASE_3_SPEC.md) earns 820 points at 500 m. A later 600 m run with 10 flakes and no combo earns 700 points. The menu should show **Best score 820** and Game Center should show **600 m**.

Add four one-time achievements for scored runs. **First Tracks** requires a landed trick, **Hat Trick** requires a 3× ramp combo, **After Dark** requires 2,500 m and **Clean Line** requires 1,000 m without a damaging hit from the start. Practice never qualifies.

### Submission contract

- Add a native `Platform/GameCenter.swift` service. Initialize `GKLocalPlayer` at launch, handle authentication UI outside active play and expose a **Leaderboards** action from the menu and results. Allow immediate offline play if sign-in is unavailable or declined. Omit native controls in a browser.
- Freeze playable distance when capture begins or the player taps **End run**. The current `stepCaught` advances scenery during the catch animation. Exclude that drift from the result, section reached, achievements and submitted metres. Capture and manual finish both use the [Phase 3 settlement](PHASE_3_SPEC.md).
- On starting a run, register its ID, mode and difficulty with Swift. After local settlement succeeds, send a single `runFinished` message with that ID, mode, rating, whole metres, elapsed riding time and achievement flags. Swift checks the active run, allowed rating, plausible distance and duplicate ID. Exclude practice, assisted continues, debug jumps and test replays. Never send the rider or yeti names.
- For a known authenticated player, keep only the highest unsent metres per board and pending achievement IDs. Retry when that same player reconnects. Never assign a guest run to a later sign-in or post one account's results under another. Keep an unavailable service from delaying local settlement or replay.
- Exercise account changes, duplicate notifications, lower subsequent scores, ties, cancellation and airplane mode. Use test accounts where appropriate. Prerelease Game Center data can be visible to friends. Stop test submissions and clear leaderboard test data before review.

## 5. Run the beta

| Round | Audience | Decision |
|---|---|---|
| Internal | Two to five eligible team members | Validate a signed Release archive, fresh install, upgrade, offline start, all boards, purchases with earned flakes and crash reporting. |
| External | Ten to twenty invited players across phone sizes and skill levels | Supply beta details and review contact, submit the first external build for TestFlight review, then invite the group after approval. Let the first three runs happen without coaching. |
| Candidate | Repeat testers plus five newcomers | Retest fixes against the same routes. Compare first unlock, trick discovery, readability and device traces with the previous build. |

**Tester prompt**

> Play three runs and try to change your board. Where did you first feel in control? What caught you by surprise? If a hit felt unavoidable, send a screenshot with your difficulty and approximate distance. Let us know if your phone got warm or the game started stuttering.

Advance to [Phase 6](PHASE_6_SPEC.md) when the device targets pass, all three boards record correct distances, and there are no unresolved reproducible crashes, lost unlocks, duplicate credits or blocked controls. In the five-person newcomer check, aim for four to land a practice trick and afford Switchback within three scored runs. Report the actual counts, device coverage and remaining issues before deciding to proceed.

### Apple references

- [Privacy manifest reasons](https://developer.apple.com/documentation/bundleresources/app-privacy-configuration/nsprivacyaccessedapitypes/nsprivacyaccessedapitypereasons) and [required API declarations](https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api)
- [Game Center configuration](https://developer.apple.com/help/app-store-connect/configure-game-center/manage-an-app-version-for-game-center/), [authentication](https://developer.apple.com/documentation/gamekit/authenticating-a-player) and [leaderboard settings](https://developer.apple.com/help/app-store-connect/reference/game-center/leaderboards)
- [Game Center beta testing](https://developer.apple.com/help/app-store-connect/configure-game-center/overview-of-testing-game-center) and [leaderboard test data](https://developer.apple.com/help/app-store-connect/configure-game-center/remove-leaderboard-test-data/)
- [TestFlight distribution and feedback](https://developer.apple.com/testflight/)
