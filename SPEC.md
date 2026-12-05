# Fall Line Yeti: Spec and Handoff

Version 4 (iOS shell and character redesign), 2026-12-05

## 1. What it is

A 3D endless snowboard runner for iPhone. The rider glides across an open slope, following the player's thumb, dodging obstacles while a yeti chases from behind. Each crash lets the yeti close the gap. When the gap hits zero the run ends.

- **Target platform:** iOS, iPhone first, portrait only. iPad runs the iPhone layout for now.
- **Distribution:** App Store, built and submitted from Xcode.
- **Minimum iOS:** 17 (proposed; confirm before the Xcode project is created).
- **Performance target:** steady 60 fps on an iPhone 12 (A14), 120 fps on ProMotion devices where it holds without throttling.
- **Game build:** `web/index.html` (JavaScript, Three.js r128 bundled locally, Web Audio, one page). It is the shipping game: the iOS app in `ios/` loads it from the app bundle. It works fully offline.

## 2. Port approach

**Decision (2026-12-05): Approach B.** The game ships as the bundled web page in a small UIKit app (`ios/`). Reasons: it keeps one codebase that is already playable, it is fully offline, and it reaches TestFlight in days. Section 5 stays engine-neutral, so a later move to Approach A is still a port of logic and numbers, not a redesign. Revisit if WebGL frame pacing or thermals on an iPhone 12 miss the performance target.

The options as compared:

| | A. Native Swift (recommended) | B. Web game in a native shell |
|---|---|---|
| What | SwiftUI for menus and HUD, a 3D engine for the slope (RealityKit, or SceneKit while it still ships) | `WKWebView` in a small Swift app loading the bundled `index.html` |
| Effort | Full rewrite of sim, render and UI | Days. Bundle Three.js and fonts locally, add native bridges |
| Feel and performance | Best. Native touch, haptics, audio, frame pacing | Good on recent phones; WebGL in a web view runs hotter and has less control over frame pacing |
| Store integration | Direct (StoreKit 2, Game Center, ad SDKs) | Needs a JavaScript-to-Swift bridge for each |
| Review risk | Low | Low for a real game, but Apple rejects apps that feel like a website |

The game is built only from primitives (no imported models, no audio files), so a native rewrite is mostly a port of logic and numbers. The rest of this spec is written so it holds for either approach: section 5 (mechanics) is engine-neutral, and section 8 maps the web code to the Swift layout.

## 3. Files in this handoff

| File | What it is |
|---|---|
| `web/index.html` | The game. Runs in the iOS app, or open it in any browser. |
| `web/vendor/three.min.js` | Three.js r128 (MIT), bundled so nothing loads from the network. |
| `ios/FallLineYeti.xcodeproj` | Xcode project for the iOS app (UIKit, `WKWebView`). |
| `ios/FallLineYeti/` | Swift shell: `AppDelegate`, `SceneDelegate`, `GameViewController`, `Platform/` (haptics, persistence, audio), `Info.plist`, `Assets.xcassets` (app icon, launch color). |
| `Yeti Fall Line characters.pdf` | Character sheets for the yeti and rider, scale lineup and key art. The source for section 5.9. |
| `v1-2d-canvas.html` | The first version (2D canvas, three lanes). Reference only. |
| `SPEC.md` | This document. |
| `README.md` | How to run. |

To play in a browser: `npx serve web`, then open the LAN address on a phone. Add `?debug` for the debug overlay (fps, speed, `prog()`, gap, safe line, thermal state). Debug builds of the iOS app show it automatically.

## 4. Controls

Touch is the only shipping input. Keyboard controls stay in the game for the Simulator and hardware keyboards.

| Action | Touch | Debug keyboard |
|---|---|---|
| Move sideways | Slide thumb left/right; the rider follows and glides there | Left/Right or A/D (one lane per press) |
| Jump | Flick up (30 pt) | Up, W, or Space |
| Tuck | Flick down (30 pt) | Down or S |
| Fast-drop in air | Flick down while airborne | Down while airborne |
| Pause | Pause button (top corner, inside the safe area) | P or Esc |

Touch steering is position-based, not hold-based. Sliding across 60% of the screen width covers the whole slope. Letting go leaves the rider where they are. You don't need to keep holding.

A flick must cover 30 pt vertically within 150 ms, so slow drift while steering never triggers a jump or tuck. The sideways part of a flick is undone, so flicking doesn't nudge the rider off their line.

### 4.1 Mobile input rules

- The whole screen below the HUD is the touch area. No on-screen buttons during a run except Pause.
- Keep gestures off the screen edges that iOS owns: ignore touches that start within 20 pt of the bottom edge (home indicator, `EDGE_PX` in `wire`), and defer system gestures on the top and bottom edges during a run (`preferredScreenEdgesDeferringSystemGestures`), so a flick never opens Control Center or Notification Center by accident.
- Use one touch at a time. A second finger is ignored until the first lifts.
- Haptics: light impact on jump and landing, medium on a soft hit (and a cracked shield), heavy on a hard hit and when caught, success on a shield or hot wax pickup. UIKit feedback generators respect the system haptics setting. The page sends `{type:'haptic'}` messages; `Platform/Haptics.swift` plays them.

## 5. Core mechanics

### 5.1 Glide model (`stepRun`)

`G.tx` is the target x, from -4.2 to 4.2. A thumb drag sets it to the x where the touch began plus the drag distance times a scale. `move(dir)` (keys) snaps it to the next of five lanes, `LANE_W = 2.1` apart.

1. Wanted sideways speed = `(tx - x) * 10`, capped at `latMax * 1.5` (halved while stumbling).
2. `G.vx` eases toward it at 20/s on snow, 10/s in the air. One lane takes about 0.2 s.
3. Board angle `G.yaw` follows `vx / latMax` for the carve look.

- `latMax = 6 + speed * 0.16` (units/s).
- `G.skid = wanted vx - actual vx`. It drives the visual board over-rotation and the spray amount.
- Faster lane changes: raise the `10` gain and the `20` rate together, keeping rate about 2x gain or the glide overshoots.

### 5.2 Jump and tuck

- Jump: launch velocity 7.6, gravity 26. Peak about 1.1 units, airtime about 0.58 s.
- Tuck lasts 0.6 s. Tucking in the air sets downward velocity to -14 and tucks on landing.

### 5.3 Yeti gap (the health system)

`G.gap` runs 0 to 1. The HUD bar shows it.

- Soft hit (rock, log, gate, skier): gap drops by `soft`, speed x0.7.
- Hard hit (tree, snowcat): gap drops by `hard`, speed x0.45.
- Snowball: gap drops by `soft * 0.75`.
- After any hit: 0.6 s stumble, 0.85 s of invulnerability.
- Recovery: gap refills at `rec` per second, only while not stumbling and above 88% of target speed.
- Gap at 0 triggers the caught sequence (1.3 s), then game over.

### 5.4 Difficulty table (`DIFFS`)

| | Blue | Black | Double Black |
|---|---|---|---|
| Start speed `v0` | 20 | 23 | 27 |
| Top speed `vMax` | 34 | 42 | 50 |
| Speed gain per metre `ramp` | 0.008 | 0.012 | 0.015 |
| Soft hit cost | 0.26 | 0.36 | 0.50 |
| Hard hit cost | 0.48 | 0.62 | 1.00 (run over) |
| Gap recovery per second | 0.06 | 0.04 | 0.028 |
| Row spacing in seconds, start to top speed | 1.25 to 0.80 | 1.08 to 0.62 | 0.95 to 0.52 |
| Seconds between snowballs | 11 to 16 | 6 to 10 | 4 to 7 |
| Starting gap | 0.82 | 0.72 | 0.62 |

`prog()` is 0 to 1 progress from `v0` to `vMax`. Most scaling keys off it.

### 5.5 Obstacles

| Kind | Hit type | How to avoid | Collision half-width |
|---|---|---|---|
| Tree | Hard | Steer | 0.55 |
| Snowcat | Hard | Steer | 1.45 |
| Rock | Soft | Steer, or jump (height 0.6+) | 0.70 |
| Log | Soft | Steer, or jump (height 0.45+) | 1.50 |
| Gate | Soft | Steer, or tuck | 1.70 |
| Skier | Soft | Steer, or jump (height 1.0+). Drifts sideways as it nears. | 0.45 |

The rider adds 0.25 to each half-width. Collision is a swept check on z, so fast frames cannot skip an obstacle.

### 5.6 Row generator (`spawnRow`)

Rows spawn at z = -135 and scroll toward the rider at z = 0.

1. Move the safe line `G.pathX` to a lane, a random number of lanes away (at least 1 allowed, more if `rowTime * latMax * 0.55` covers them).
2. Place `2 + round(prog * 2.5) + coin flip` obstacles at random x, rejecting any that overlap the safe line (half-width 1.55 shrinking to 1.2) or each other.
3. With probability `0.10 + 0.42 * prog`, put a log, gate, or rock on the safe line itself, forcing a jump or tuck.
4. Either drop a power-up (every 520 to 900 m) or, 65% of the time, a line of five snowflakes tracing the safe line.

This guarantees one survivable line per row. It does not guarantee the line is comfortable.

### 5.7 Snowballs (`throwBall`)

The yeti throws at where the rider is heading (`G.tx`). A red ring marks the landing spot for 1.1 s. Being within 1.0 unit at impact (and below jump height 1.0) counts as a hit.

### 5.8 Pickups

- **Snowflake:** +1 flake. Score = metres + flakes x 10.
- **Shield:** absorbs one hit.
- **Hot wax:** 3 s of 1.3x speed and invulnerability, and +0.3 gap.

### 5.9 Visual style: Yeti Fall Line character sheets

Source: `Yeti Fall Line characters.pdf` (character 01 the yeti, character 02 the rider, scale lineup, key art).

- **World palette:** snow `#f8f6fb`, sky lavender `#bcaedb` to rose `#e4c8dc` to a peach horizon glow `#f6d6c4`, mountains `#c2b5de` (far) and `#a99bd0` (near) with white caps, pines `#3f7a5c` / `#4a8766` / `#5a9573` with snow resting on each tier, fog `#e9dfee`. Shadows are lavender (`#8a7fb5` blobs, `#b3abc9` hemisphere ground light), never grey.
- **UI palette:** background `#f1eef5`, cards `#fbfafd`, ink navy `#2a2848`, ember orange `#e8562a` (primary buttons, danger), deep teal `#2a8c93` (gap bar, best score), glacier teal `#3fb6b0` (shield), honey `#edb65a` (warning, hot wax), violet `#6e5bc9` (focus, selection, flakes). CSS tokens are on `:root`; 3D colors are in `MAKE`, `makeTree`, `buildRider`, `buildYeti` and `initGL`. In Swift, keep them in one `Palette` enum or asset catalog.
- **Light:** one key light from the upper right (matching the sun), a warm-white sky and lavender ground hemisphere light.
- **Type:** system fonts only, so nothing loads from the network and nothing needs bundling. Display text is SF Pro Rounded at heavy weights (`ui-rounded`, 900), close to the key art title. Body text is SF Pro (`-apple-system`). Other platforms fall back to Arial Rounded and the system UI font.
- **UI:** white cards with soft drop shadows, rounded buttons that press down, a gap bar that goes teal, then honey, then orange and shakes when the yeti is close, toasts that pop in.
- **The yeti (character 01):** a hunched ape about 3.2 units tall. Long arms hanging to the knees, heavy shoulders, short thick legs. Fur is one shape set: a hashed vertex displacement roughens the silhouette, longer strands hang on the underside, vertex colors put lavender `#b3abc9` into the creases and underside, and a strand texture adds direction (`furGeo`, `furTex`). Bare hide `#5a6378` on the face, hands and feet carries the read at small sizes. Small deep-set amber eyes `#e0a030`, a dark brow ridge, an open mouth `#2a1418` with two fangs, claws `#e6dac4` on hands and feet. No headwear by default.
- **The rider (character 02):** about 1.3 units tall in an athletic carving stance: knees loaded, arms out for balance, board nose pointing down the fall line. Defaults: jacket `#e8562a` (puffer baffles, a light chest stripe, a zipper), pants `#2a8c93`, gaiter `#3fb6b0`, board `#edb65a` over a darker base, helmet `#3a4250` with one specular highlight (Phong), goggles over the eyes with a mirrored lens `#6e5bc9` that reflects the sunset (gradient to rose and peach). Folds only at the knees, elbows and waist. Each piece is a flat base color, so recoloring needs no new shading.
- **Scale:** yeti 3.2, rider 1.3 in stance (about 1.75 standing). This is the PDF's proposed ratio; retune once the camera is final.
- **Motion:** the rider squashes on landing, stretches while rising and does a small breathing bounce while riding. The yeti squashes and stretches as it hops (`bodyG` scale) and swings its arms, reaching as the gap closes. The menu shows the yeti looming behind the rider, as in the key art. Pickups bob. Snow and spray use a soft round dot texture (`dotTex`). Bobbing, squash and stretch and camera shake all turn off under Reduce Motion.
- **Saved looks:** a saved option that is no longer in the palette falls back to the default on load.

## 6. Customization

Defined by `SCHEMA` and `DEF`. Adding an option means adding to the schema and handling it in `buildRider` or `buildYeti`.

- **Rider:** name, jacket, pants, headgear (helmet, beanie, hood), helmet or hat color, goggle lens, gaiter, skin tone, board color, board graphic (solid, stripes, split), extra (none, backpack)
- **Yeti:** name, fur, face/hands/feet (hide), eyes, headwear (none, horns, mohawk, earmuffs)

Every option is a `[value, name]` pair. The name is the VoiceOver label for color swatches (for example "Jacket: Ember orange").

`applyLooks()` rebuilds both models after any change. Geometries and materials are cached (`GEO`, `MAT`), so rebuilding is cheap. Keep the same caching in Swift (shared meshes and materials).

Player-entered names are shown only on the player's own device. If names ever appear to other players (leaderboards, sharing), they need a profanity filter and a report path (App Store Review Guideline 1.2).

## 7. iOS app requirements

### 7.1 Screen and layout

- Portrait only. Lock orientation in the target settings.
- Full screen. The status bar is always hidden (so the layout never jumps when it toggles); the home indicator auto-hides during a run.
- All HUD and buttons inside the safe area (notch, Dynamic Island, home indicator). The 3D view draws edge to edge.
- Support every iPhone size from the smallest supported model up to Pro Max. Test the HUD on the narrowest and the tallest.
- Respect Dynamic Type in menus where it fits; the in-run HUD can stay a fixed size.

### 7.2 App lifecycle

- Pause the run when the app leaves the foreground (call, app switcher, Control Center, lock). `SceneDelegate` calls `window.FLY.pause()` on `sceneWillResignActive`; the page also pauses on `visibilitychange` and `pagehide`.
- Stop the render loop while paused or backgrounded to save battery. Done: `frame` stops requesting frames in `pause` or when hidden; `kick()` restarts it on the next state change.
- On return, stay on the pause screen. Never resume a run automatically.

### 7.3 Simulation timing

- Keep the fixed max dt of 34 ms. On 120 Hz devices the sim takes smaller steps; all rates in section 5 are per second, so feel should match.
- Play-test on a ProMotion device and a 60 Hz device to confirm.

### 7.4 Audio

- Sounds are generated (Web Audio oscillator beeps), no audio files.
- Audio session category: ambient, so the game mixes with the player's music and is silent when the ringer switch is off. Set natively in `Platform/Audio.swift` and in the page with `navigator.audioSession.type = 'ambient'`. Confirm on a device with the ringer switch off.
- Keep the in-game mute toggle and save it.

### 7.5 Persistence

The page keeps one state object `S` (looks, difficulty, best scores, mute), saved as JSON under the key `fall-line-yeti.v2`.

- In the iOS app, each save is posted to `Platform/Persistence.swift`, which validates the JSON and stores it in `UserDefaults`. At launch the shell injects it as `window.__FLY_SAVED` before the page script runs.
- In a browser, `localStorage` is used. A `v1` save still loads: scores, difficulty and mute carry over; looks that are not in the new palettes fall back to the defaults.
- Later: iCloud key-value storage so looks and best scores follow the player between devices.
- Purchases are never stored only locally. StoreKit 2 is the source of truth for what the player owns.

### 7.6 Performance and thermals

- Obstacles, pickups, snowballs and their landing rings are pooled (`POOL`, `release`): models are hidden and reused, not rebuilt per spawn. Decor already recycles.
- Particle counts are fixed (160 spray, 240 snow).
- `ProcessInfo.thermalState` is forwarded to `window.FLY.thermal(level)`. At `.serious` or worse the page caps the pixel ratio at 1.25, draws a third of the snowfall and halves spray and puffs.
- Profile with Instruments (Metal System Trace, Time Profiler) on the oldest supported device.

### 7.7 Accessibility

- Reduce Motion turns off bobbing, squash and stretch, and camera shake.
- VoiceOver labels on every menu button and customizer option (swatches use color names). Runs themselves are not playable with VoiceOver.
- Gap bar color is never the only signal: the bar also shakes and the yeti gets closer on screen.

## 8. Code map

### 8.1 Game (`web/index.html`, single script)

| Section | Key names | Notes |
|---|---|---|
| Helpers and options | `$`, `clamp`, `lerp`, palettes, `DEF`, `SCHEMA`, `DIFFS` | Data only |
| Native bridge | `native`, `haptic`, `window.FLY` | Messages to and from the iOS shell; no-ops in a browser |
| Saved state | `S`, `load`, `save` | All `localStorage` access is wrapped in try/catch |
| Sound | `tone`, `sfx` | Oscillator beeps, no audio files |
| Model builders | `MAKE`, `makeTree`, `buildRider`, `buildYeti`, `pose`, `limb`, `furGeo`, `furTex` | Primitives only, no imported models |
| Scene setup | `initGL`, `resize`, `setView` | Sky, fog, lights, slope, decor, trail, particles |
| Game state | `G` | One mutable object |
| Simulation | `stepRun`, `stepCaught`, `stepIdle`, `step`, `addEnt`, `release` | Fixed max dt of 34 ms; entities pooled |
| Render | `render` | Three camera modes: chase, customizer, game over |
| Flow and UI | `setState`, `startRun`, `gameOver`, `updateHud`, `buildFields` | States: `menu`, `custom`, `run`, `pause`, `caught`, `over` |
| Input | `wire`, `jump`, `duck` | Pointer and key handlers |
| Loop | `frame`, `kick`, `debugHud` | Stops while paused or hidden |

### 8.2 iOS shell (Approach B, built)

| Swift file | Does |
|---|---|
| `AppDelegate.swift` | Sets the ambient audio session; uses `SceneDelegate` |
| `SceneDelegate.swift` | One window; pauses the game on resign active and background |
| `GameViewController.swift` | `WKWebView` loading `web/index.html` from the bundle; `fly` message handler; status bar, home indicator and edge-gesture rules; thermal state; reloads if the web process dies |
| `Platform/Haptics.swift` | Impact and notification feedback from 4.1 |
| `Platform/Persistence.swift` | `UserDefaults` storage for the saved JSON |
| `Platform/Audio.swift` | `AVAudioSession` category `.ambient` |

Build settings: iPhone only (iPad runs it in compatibility mode), portrait only, iOS 17.0 minimum, `ITSAppUsesNonExemptEncryption` NO, launch screen color `LaunchBackground` (`#f1eef5`). The bundle ID is a placeholder (`com.example.FallLineYeti`); set it and the team before the first device build.

### 8.3 Swift layout if moving to Approach A later

| Swift file or group | Ports from | Notes |
|---|---|---|
| `Config/Tuning.swift` | `DIFFS`, lane and spawn constants | Every number in sections 5 and 11 lives here |
| `Config/Looks.swift` | `SCHEMA`, `DEF`, palettes | `Codable` |
| `Sim/GameState.swift` | `G` | Plain struct, no rendering imports |
| `Sim/Simulation.swift` | `stepRun`, `stepCaught`, `stepIdle`, `spawnRow`, `throwBall` | Pure logic, unit tested |
| `Render/SlopeScene.swift` | `initGL`, `render`, `setView` | Camera modes, fog, lights |
| `Render/Models.swift` | `MAKE`, `makeTree`, `buildRider`, `buildYeti`, `pose` | Cached meshes and materials |
| `Input/TouchSteering.swift` | `wire` pointer handlers | Steering, flick detection, edge rules from 4.1 |
| `UI/` | Menu, customizer, HUD, pause, game over | SwiftUI views over the 3D view |
| `Platform/Persistence.swift` | `S`, `load`, `save` | `UserDefaults` |
| `Platform/Audio.swift` | `tone`, `sfx` | `AVAudioEngine`, ambient session |
| `Platform/Haptics.swift` | (new) | See 4.1 |
| `Platform/Store.swift`, `Ads.swift`, `GameCenter.swift`, `Analytics.swift` | (new) | See section 10 |

States stay the same: `menu`, `custom`, `run`, `pause`, `caught`, `over`.

### 8.4 World conventions

- Rider stays at z = 0. The world scrolls toward +z. Forward is -z. RealityKit and SceneKit use the same right-handed, y-up axes as Three.js, so positions carry over unchanged.
- 1 unit is about 1 metre. Rider is about 1.3 units tall in stance, the yeti about 3.2.
- The `world` group is tilted -0.13 rad on x to make the slope read as downhill.
- Fog runs 55 to 132 units and hides the spawn line at -135.
- The customizer and game-over screens show the 3D scene in the top 40% of the screen. The game does this with a viewport and scissor on one canvas (clearing the full canvas first).

## 9. Known issues and untested areas

- **Not hand-played on a phone.** Only an automated smoke test (menu, customizer, a run, game over) has been run. Difficulty and feel need a real tuning pass on an iPhone.
- **Close-yeti camera unverified.** The yeti was moved 1.7 units left of the rider so it stops blocking the view. That framing has not been checked at very small gaps or in a tall portrait screen.
- **iOS project not yet built in Xcode.** The project file, Swift sources and asset catalog were written without Xcode on hand (the project file passes `plutil -lint`). Expect to set the team and bundle ID, and possibly fix small compile issues, on the first build.
- **Not checked on a device:** haptics, the ambient audio session with the ringer switch off, edge-gesture deferral, and the thermal path.
- **Name.** The character sheets and key art say "Yeti Fall Line"; the app and this spec say "Fall Line Yeti". Pick one before reserving the name in App Store Connect.
- **App icon** is a first pass drawn from the yeti sheet. Replace it with final art.
- **Customizer sheet background** is `rgba(251,250,253,.99)` on purpose. A fully opaque scrolling panel over the WebGL canvas blanked the canvas in headless Chromium.
- **No real shadows.** Blob shadows only. Fine to keep on mobile.
- **Flakes have no use yet** beyond score.

## 10. Roadmap to the App Store

### Engineering

1. ~~Decide Approach A or B and create the Xcode project~~ Done: Approach B, `ios/`. Still to do: set bundle ID and team, confirm minimum iOS.
2. Port the simulation first, with no rendering, and write tests: the row generator always leaves a reachable line, swept collision never skips, gap math matches 5.3.
3. ~~Pool entities instead of creating nodes per spawn.~~ Done.
4. Hand-play on a small iPhone and a Pro Max; check the HUD and the close-yeti camera in tall portrait.
5. ~~Add a debug overlay: speed, `prog()`, gap, safe line, fps, thermal state.~~ Done (`?debug`, or any Debug build of the app).
6. Ship a TestFlight build to a handful of players before any monetization work.

### Game feel

1. Tune carving rates and `latMax` by hand on a small iPhone and a Pro Max.
2. Add tricks in the air (spin or grab) for bonus flakes.
3. Terrain variety: rollers, jumps, narrow chutes, a second biome after 2,000 m.
4. Yeti behaviors: swipe attack at close range, more than one throw pattern.

### Monetization and retention

1. Flake economy: persist total flakes, price the customizer options, lock most by default.
2. In-app purchases with StoreKit 2: a flake pack or two and a one-time "remove ads". Include a Restore Purchases button (required).
3. Rewarded ads: "continue once" on the game-over screen, "double flakes" after a run. Put both behind one `Ads` protocol so the SDK (AdMob, AppLovin MAX or similar) can be swapped. Ads only when the player taps to watch; no interstitials mid-run.
4. Game Center: a leaderboard per difficulty (best distance) and a few achievements.
5. Analytics events: `run_start`, `run_end` (distance, cause, difficulty), `item_unlocked`, `ad_shown`, `purchase`.
6. Daily missions for retention.

### Submission checklist

- App icon (1024 x 1024, no transparency): first pass in place. Launch screen: solid `#f1eef5` in place.
- Screenshots for the required iPhone sizes, plus an optional 15 to 30 s app preview video.
- Privacy policy URL and App Privacy answers. Ad and analytics SDKs collect data and must be declared, along with their privacy manifests.
- App Tracking Transparency prompt only if an ad SDK uses the advertising identifier for tracking; otherwise serve non-personalized ads and skip the prompt.
- Age rating questionnaire (expect 4+).
- Export compliance: no non-exempt encryption (set `ITSAppUsesNonExemptEncryption` to NO).
- Reserve the name "Fall Line Yeti" in App Store Connect early.

## 11. Tuning cheat sheet

Names are from `web/index.html`.

| Want | Change |
|---|---|
| Thumb more or less sensitive | The `.6` (screen-width fraction) in the `pointerdown` handler in `wire` |
| Flicks easier or harder to trigger | `FLICK_PX` and `FLICK_MS` in `wire` |
| Bigger or smaller ignored strip at the bottom edge | `EDGE_PX` in `wire` |
| Snappier glide | Raise the `10` gain and `20` rate in the lane block of `stepRun` |
| More lanes or wider lanes | `LANE_MAX` and `LANE_W` (keep `LANE_MAX * LANE_W` under `HALF = 5.3`) |
| Easier rows | Raise the safe half-width `lerp(1.55, 1.2, p)` in `spawnRow` |
| Fewer forced jumps | Lower `0.1 + 0.42 * p` in `spawnRow` |
| Slower ramp | Lower `ramp` in `DIFFS` |
| Kinder yeti | Lower `soft` and `hard`, raise `rec` in `DIFFS` |
