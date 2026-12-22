# Abominable Snowboarder: Spec and Handoff

The game was renamed from *Fall Line Yeti* on December 16, 2026. Internal identifiers keep the old name.

Version 6 (character models and animation), 2026-12-12

See [Phase 2](PHASE_2_SPEC.md) for the character preview, camera checks and device acceptance checklist.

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

The game builds meshes and generates audio locally (no imported models or audio files), so a native rewrite is mostly a port of logic and numbers. The rest of this spec is written so it holds for either approach: section 5 (mechanics) is engine-neutral, and section 8 maps the web code to the Swift layout.

## 3. Files in this handoff

| File | What it is |
|---|---|
| `web/index.html` | The game and character models. Runs in the iOS app or a WebGL browser. |
| `web/alpine.js` | Generates the panorama, snow, banks, trees and shadows. The app bundles the entire web folder. |
| `tests/scene.cjs` | Offline scene and camera checks. Run `node tests/scene.cjs` from the repository root. |
| `tests/progression.cjs` | Offline checks for save migration, run settlement, unlocks, combos and practice. Run `node tests/progression.cjs`. |
| `tests/harness.cjs` | Loads the game into Node with the DOM, GPU, storage and iOS bridge stubbed. Shared by both test files. |
| `web/audio.js` | Synthesizes the sound effects, wind and soundtrack. |
| `tests/flow.cjs` | Offline checks for close calls, Flow, trick strings and goals. Run `node tests/flow.cjs`. |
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
| Grab | Lift your thumb, then flick up again while airborne | Up, W, or Space while airborne |
| Spin | Flick left or right (50 pt) while airborne | Q or E |
| Tuck | Flick down (30 pt) | Down or S |
| String tricks | Flick again as a trick finishes. After a grab, another flick up is a backflip | The same keys again |
| Full Send | Tap anywhere when Flow is full | F or Enter |
| Fast-drop in air | Flick down while airborne | Down while airborne |
| Pause | Pause button (top corner, inside the safe area) | P or Esc |

Touch steering is position-based, not hold-based. Sliding across 60% of the screen width covers the whole slope. Letting go leaves the rider where they are. You don't need to keep holding.

A flick must cover its distance within 150 ms. An up or down flick preserves your steering line. A sideways spin flick also steers the rider.

### 4.1 Mobile input rules

- The whole screen below the HUD is the touch area. No on-screen buttons during a run except Pause.
- Keep gestures off the screen edges that iOS owns: ignore touches that start within 20 pt of the bottom edge (home indicator, `EDGE_PX` in `wire`), and defer system gestures on the top and bottom edges during a run (`preferredScreenEdgesDeferringSystemGestures`), so a flick never opens Control Center or Notification Center by accident.
- Use one touch at a time. A second finger is ignored until the first lifts.
- Light haptics play on jump and landing, medium on a soft hit or cracked shield, and heavy on a hard hit or capture. A shield, hot wax or a landed trick triggers the success feedback. UIKit plays the page's haptic messages through `Platform/Haptics.swift`.

## 5. Core mechanics

### 5.1 Glide model (`stepRun`)

`G.tx` is the target x, from -4.2 to 4.2. A thumb drag sets it to the x where the touch began plus the drag distance times a scale. `move(dir)` (keys) snaps it to the next of five lanes, `LANE_W = 2.1` apart.

1. Wanted sideways speed = `(tx - x) * 10`, capped at `latMax * 1.5` (halved while stumbling).
2. `G.vx` eases toward it at 20/s on snow, 10/s in the air (`ease`, which gives the same glide at any frame rate). One lane takes about 0.2 s.
3. Board angle `G.yaw` follows `vx / latMax` for the carve look.

- `latMax = 6 + speed * 0.16` (units/s).
- `G.skid = wanted vx - actual vx`. It drives the visual board over-rotation and the spray amount.
- Faster lane changes: raise the `10` gain and the `20` rate together, keeping rate about 2x gain or the glide overshoots.

### 5.2 Jumps, ramps and tricks

- Jump: launch velocity 7.6, gravity 26. Peak about 1.1 units, airtime about 0.58 s.
- Tuck lasts 0.6 s. Tucking in the air sets downward velocity to -14 and tucks on landing.
- Snow ramps have violet arrows and orange markers. Ride up a ramp for an automatic launch from the lip. A centered launch gives about 0.9 s of airtime.
- A grab takes 0.27 s and earns two flakes, a 360 takes 0.37 s and earns three, and a backflip (flick up again after a grab) takes 0.46 s and earns four. The game awards flakes on landing. A hit or fast-drop cancels every trick on that jump.
- Tricks can be strung together. A flick in the second half of a trick queues the next one. Two or more tricks on one jump pay their points once more as style. Two 360s the same way count as a 720. If the last trick is cut short by the landing, the completed ones still pay and keep the chain. Practice allows one trick per jump.
- Reduce Motion suppresses the 360 rotation while keeping the trick timing and reward.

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
2. Starting with the first row at or after 60 m, place a ramp on the safe line when one is due. The next ramp is eligible 155 to 210 m later. Space the next obstacle row beyond the landing zone at hot wax speed.
3. On other rows, place `2 + round(prog * 2.5) + coin flip` obstacles at random x, rejecting any that overlap the safe line (half-width 1.55 shrinking to 1.2) or each other.
4. With probability `0.10 + 0.42 * prog`, put a log, gate, or rock on the safe line itself, forcing a jump or tuck.
5. Either drop a power-up (every 520 to 900 m) or, 65% of the time, a line of five snowflakes tracing the safe line.

This guarantees one survivable line per row. It does not guarantee the line is comfortable.

### 5.7 Snowballs (`throwBall`)

The yeti throws at where the rider is heading (`G.tx`). A red ring marks the landing spot for 1.1 s. Being within 1.0 unit at impact (and below jump height 1.0) counts as a hit.

### 5.8 Pickups

- **Snowflake:** +1 flake. Score = metres + flakes x 10.
- **Shield:** absorbs one hit.
- **Hot wax:** 3 s of 1.3x speed and invulnerability, and +0.3 gap.

### 5.8a Close calls, Flow and Full Send

- **Close call:** passing an obstacle with 0.6 m or less between it and the rider pays 10 style points times the streak (up to 5). A streak lapses after 6 s without a close call, or on a crash. Style points are part of the score only; Game Center ranks distance.
- **Flow** fills from close calls (0.14), jumping or tucking past an obstacle (0.07), tricks (0.06 per flake earned) and flakes (0.012). A crash halves it.
- **Full Send:** a tap spends a full bar for 3.2 s of hot wax speed and protection, and +0.3 gap. Obstacles hit during it (or during hot wax) smash for 15 points each. 0.5 s of protection follows as the speed runs out.
- Constants: `FLOW`, `SEND` and `CLOSE`.

### 5.8b Goals and the longest run

- Three goals are active at a time, taken in order from `GOALS`. They pay flakes when a run settles, in the same save as the run. After the last one the list repeats with higher targets. Practice and fixed-seed replays never count.
- A banner across the trail marks the longest run on the current rating (from 150 m).

### 5.9 Visual style: Yeti Fall Line character sheets

Source: `Yeti Fall Line characters.pdf` (character 01 the yeti, character 02 the rider, scale lineup, key art).

- **World palette** The sky ranges from indigo to rose and apricot behind two snowcapped ranges and three foothill layers. Three spruce shapes share vertex colors and instanced geometry. The trail has a repeating snow texture with blue edges, snowbanks and an interpolated carve track that widens in turns and breaks during jumps.
- **UI palette:** background `#f1eef5`, cards `#fbfafd`, ink navy `#2a2848`, ember orange `#e8562a` (primary buttons, danger), deep teal `#2a8c93` (gap bar, best score), glacier teal `#3fb6b0` (shield), honey `#edb65a` (warning, hot wax), violet `#6e5bc9` (focus, selection, flakes). CSS tokens are on `:root`; 3D colors are in `MAKE`, `web/alpine.js`, `buildRider`, `buildYeti` and `initGL`. In Swift, keep them in one `Palette` enum or asset catalog.
- **Light** A warm key from the upper right, cool fill from the front and lavender bounce light illuminate characters. The scenery uses painted highlights and shadows.
- **Type:** system fonts only, so nothing loads from the network and nothing needs bundling. Display text is SF Pro Rounded at heavy weights (`ui-rounded`, 900), close to the key art title. Body text is SF Pro (`-apple-system`). Other platforms fall back to Arial Rounded and the system UI font.
- **UI:** white cards with soft drop shadows, rounded buttons that press down, a gap bar that goes teal, then honey, then orange and shakes when the yeti is close, toasts that pop in.
- **The yeti (character 01)** A hunched ape about 3.2 units tall with a contoured coat, overlapping tapered locks, heavy shoulders, articulated elbows and separate feet. Dark hide, amber eyes, moving brows and fangs keep the face distinct against the snow.
- **The rider (character 02)** A snowboarder with a quilted orange jacket, teal pants, gaiter, helmet and curved sunset goggles. Boots are fixed to the bindings on a curved honey-colored board. The knees bend as the weight shifts.
- **Scale:** yeti 3.2, rider 1.3 in stance (about 1.75 standing). This is the PDF's proposed ratio; retune once the camera is final.
- **Motion** Carving shifts the hips, board, head and arms. The knees absorb landings. The yeti alternates footfalls, throws up powder and reaches as the gap closes. See [Phase 2](PHASE_2_SPEC.md) for Reduce Motion behavior.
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

- Sounds are generated in `web/audio.js` (oscillators and one noise buffer), no audio files. Wind follows speed and carving follows the board's slide. The soundtrack gains layers with distance, changes chords by section, and darkens as the yeti closes. The game loop schedules it, so it stops with the loop.
- Music has its own toggle on the pause screen, because the ambient session mixes with the player's own music.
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

### 8.1 Game (`web/index.html` and `web/alpine.js`)

| Section | Key names | Notes |
|---|---|---|
| Helpers and options | `$`, `clamp`, `lerp`, palettes, `DEF`, `SCHEMA`, `DIFFS` | Data only |
| Native bridge | `native`, `haptic`, `window.FLY` | Messages to and from the iOS shell; no-ops in a browser |
| Saved state | `S`, `load`, `save` | All `localStorage` access is wrapped in try/catch |
| Sound | `sfx`, `hear`, `web/audio.js` | Synthesized effects, wind and music, no audio files |
| Model builders | `MAKE`, `web/alpine.js`, `buildRider`, `buildYeti`, `pose`, `bendKnee`, `coat`, `furTex`, `yetiPose` | Procedural character meshes and articulated poses |
| Scene setup | `initGL`, `Alpine.build`, `resize`, `setView` | Sky, fog, lights, slope, decor, trail, particles |
| Game state | `G` | One mutable object |
| Simulation | `stepRun`, `stepCaught`, `step`, `addEnt`, `release` | Fixed max dt of 34 ms; entities pooled |
| Render | `render` | Four camera modes cover the menu, chase, customizer and game over |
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
| `Sim/Simulation.swift` | `stepRun`, `stepCaught`, `spawnRow`, `throwBall` | Pure logic, unit tested |
| `Render/SlopeScene.swift` | `initGL`, `render`, `setView` | Camera modes, fog, lights |
| `Render/Models.swift` | `MAKE`, `web/alpine.js`, `buildRider`, `buildYeti`, `pose` | Cached meshes and materials |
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
- Fog runs 32 to 132 units and hides the spawn line at -135.
- The customizer and game-over screens show the 3D scene in the top 40% of the screen. The game does this with a viewport and scissor on one canvas (clearing the full canvas first).

## 9. Known issues and untested areas

- **Not hand-played on a phone.** Only an automated smoke test (menu, customizer, a run, game over) has been run. Difficulty and feel need a real tuning pass on an iPhone.
- **Chase framing** The visible yeti stays to the left of the rider until capture. Tests project the models at three portrait sizes and check for blocked sight lines. Confirm the feel on hardware, particularly during hits and jumps.
- **iOS build** An unsigned Debug build for generic iOS passed. Signing, installation and on-device performance still need verification.
- **Not checked on a device:** haptics, the ambient audio session with the ringer switch off, edge-gesture deferral, and the thermal path.
- **Name.** Decided: **Abominable Snowboarder**, subtitle "Outrun the yeti". The character sheets and key art still say "Yeti Fall Line" and need updated title art.
- **App icon** is a first pass drawn from the yeti sheet. Replace it with final art.
- **Customizer sheet background** is `rgba(251,250,253,.99)` on purpose. A fully opaque scrolling panel over the WebGL canvas blanked the canvas in headless Chromium.
- **Shadow tradeoff** Trees have projected silhouette textures and moving characters use soft contact shadows. There is no live shadow map.
- **Flakes have no use yet** beyond score.

## 10. Roadmap to the App Store

The drafts below describe proposed work. The current build includes the [Phase 2 characters](PHASE_2_SPEC.md), marked ramps, grabs and spins. Start physical device profiling now and repeat it as each phase lands.

| Draft | Milestone |
|---|---|
| [Phase 3](PHASE_3_SPEC.md) | Learn a trick, bank flakes and equip a first unlock. |
| [Phase 4](PHASE_4_SPEC.md) | Ride six sections of one mountain and dodge two new yeti moves. |
| [Phase 5](PHASE_5_SPEC.md) | Verify performance and saved progress on iPhone, then test distance leaderboards in a signed beta. |
| [Phase 6](PHASE_6_SPEC.md) | Validate optional purchases and restoration, prepare the App Store listing and release the game. |

### Engineering

1. ~~Decide Approach A or B and create the Xcode project~~ Done: Approach B, `ios/`. Still to do: set bundle ID and team, confirm minimum iOS.
2. Exercise the existing simulation without rendering. Test reachable lines, swept collisions and the gap math in section 5.3.
3. ~~Pool entities instead of creating nodes per spawn.~~ Done.
4. Hand-play on a small iPhone and a Pro Max; check the HUD and the close-yeti camera in tall portrait.
5. ~~Add a debug overlay: speed, `prog()`, gap, safe line, fps, thermal state.~~ Done (`?debug`, or any Debug build of the app).
6. Ship a TestFlight build to a handful of players before any monetization work.

### Game feel

1. Tune carving rates and `latMax` by hand on a small iPhone and a Pro Max.
2. ~~Add tricks in the air (spin or grab) for bonus flakes.~~ Done.
3. Introduce Pine Forest at 500 m, then Frozen Canyon, Ski Resort, Avalanche Zone and Night Mountain. Test chutes and ice before adding physical rollers.
4. Add a split throw and a close swipe with visible warnings and a reachable escape.

### Monetization and retention

1. Keep current looks free and let players spend banked flakes on six new cosmetics.
2. Add Game Center distance leaderboards per difficulty and four achievements. Keep local best scores separate.
3. The proposed launch offer is one optional, permanent cosmetic pack with StoreKit 2 and Restore Purchases. The game can also launch free without the pack.
4. The original roadmap included flake packs, optional videos for a continue or extra flakes, ad removal, event analytics and daily missions. Revisit those after launch using player feedback and the conditions in the Phase 6 draft.

### Submission checklist

- App icon (1024 x 1024, no transparency): first pass in place. Launch screen: solid `#f1eef5` in place.
- Screenshots for the required iPhone sizes, plus an optional 15 to 30 s app preview video.
- Review the privacy policy, App Privacy answers, required API reasons and any tracking permissions against the final build.
- Complete the age rating questionnaire and review regional results.
- Recheck export compliance against the existing `ITSAppUsesNonExemptEncryption` declaration.
- Confirm availability of “Abominable Snowboarder” when setting up the App Store Connect record.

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
