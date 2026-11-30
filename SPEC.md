# Fall Line Yeti: Spec and Handoff

Version 3 (iOS mobile target), 2026-11-24

## 1. What it is

A 3D endless snowboard runner for iPhone. The rider glides across an open slope, following the player's thumb, dodging obstacles while a yeti chases from behind. Each crash lets the yeti close the gap. When the gap hits zero the run ends.

- **Target platform:** iOS, iPhone first, portrait only. iPad runs the iPhone layout for now.
- **Distribution:** App Store, built and submitted from Xcode.
- **Minimum iOS:** 17 (proposed; confirm before the Xcode project is created).
- **Performance target:** steady 60 fps on an iPhone 12 (A14), 120 fps on ProMotion devices where it holds without throttling.
- **Reference build:** `index.html` (JavaScript, Three.js r128, Web Audio, one file). It is the playable prototype and the source of truth for feel and numbers until the iOS build matches it. It is no longer the shipping target.

## 2. Port approach

Development moves to Xcode. Pick one approach before starting:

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
| `index.html` | Reference 3D prototype. Open it in a browser (or Safari on a phone) to play. Needs internet once for Three.js and fonts. |
| `v1-2d-canvas.html` | The first version (2D canvas, three lanes). Reference only. |
| `SPEC.md` | This document. |
| `README.md` | Repository title. |

To run the prototype with a local server: `npx serve .` in this folder, then open the LAN address on a phone.

## 4. Controls

Touch is the only shipping input. Keyboard controls stay in the prototype and can be kept in the iOS build behind a debug flag (Simulator and hardware keyboards).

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
- Keep gestures off the screen edges that iOS owns: ignore touches that start within about 20 pt of the bottom edge (home indicator) and defer system gestures on the bottom edge during a run, so a downward flick never opens Control Center or Notification Center by accident.
- Use one touch at a time. A second finger is ignored until the first lifts (done in the prototype).
- Haptics: light impact on jump and landing, medium on a soft hit, heavy on a hard hit, success on a shield or hot wax pickup. Respect the system haptics setting.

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

### 5.9 Visual style: cozy storybook

- **Palette:** cream snow `#fbf6ee`, cocoa ink `#4a3a30`, berry `#c2614f`, honey `#e7b25c`, sage `#6f8f74`, frost blue `#5f7d95`, lavender `#a99cc4`/`#b3a6cc`, blush `#f2a7a0`. In the prototype the CSS tokens are on `:root` and the 3D colors are in `MAKE`, `makeTree` and `initGL`. In Swift, keep them in one `Palette` enum or asset catalog.
- **Sky:** a lavender-to-peach gradient, peach fog (`0xf6dcc6`), lavender mountains with snowcaps, and a low warm sun.
- **Type:** Fredoka for display text and Nunito for everything else. Both are under the SIL Open Font License, so they can be bundled in the app. The app must not load fonts from the network.
- **UI:** cream pill panels with soft drop shadows, rounded buttons that press down, a gap bar that goes sage, then honey, then berry and shakes when the yeti is close, and toasts that pop in.
- **Characters:** a chibi rider with a big head, a face looking back at the camera, blush, and goggles pushed up. The fluffy yeti has head tufts, a soft face patch, shiny eyes, blush and two tiny fangs. Earmuffs are the default.
- **Motion:** the rider squashes on landing, stretches while rising and does a small breathing bounce while riding. The yeti squashes and stretches as it hops (`bodyG` scale). Pickups bob up and down. Snow and spray use a soft round dot texture (`dotTex`). Everything turns off under the iOS Reduce Motion setting.
- **Saved colors:** a saved color that is no longer in the palette falls back to the default on load.

## 6. Customization

Defined by `SCHEMA` and `DEF`. Adding an option means adding to the schema and handling it in `buildRider` or `buildYeti`.

- **Rider:** name, jacket, pants, headgear (beanie, helmet, hood), hat/mitts/scarf color, goggle lens, skin tone, board color, board graphic (solid, stripes, split), extra (none, backpack, scarf)
- **Yeti:** name, fur, eye color, headwear (none, horns, mohawk, earmuffs)

`applyLooks()` rebuilds both models after any change. Geometries and materials are cached (`GEO`, `MAT`), so rebuilding is cheap. Keep the same caching in Swift (shared meshes and materials).

Player-entered names are shown only on the player's own device. If names ever appear to other players (leaderboards, sharing), they need a profanity filter and a report path (App Store Review Guideline 1.2).

## 7. iOS app requirements

### 7.1 Screen and layout

- Portrait only. Lock orientation in the target settings.
- Full screen. Status bar and home indicator hidden during a run.
- All HUD and buttons inside the safe area (notch, Dynamic Island, home indicator). The 3D view draws edge to edge.
- Support every iPhone size from the smallest supported model up to Pro Max. Test the HUD on the narrowest and the tallest.
- Respect Dynamic Type in menus where it fits; the in-run HUD can stay a fixed size.

### 7.2 App lifecycle

- Pause the run when the app leaves the foreground (call, app switcher, Control Center, lock). The prototype does this with `visibilitychange`; in Swift use `scenePhase`.
- Stop the render loop while paused or backgrounded to save battery.
- On return, stay on the pause screen. Never resume a run automatically.

### 7.3 Simulation timing

- Keep the fixed max dt of 34 ms. On 120 Hz devices the sim takes smaller steps; all rates in section 5 are per second, so feel should match.
- Play-test on a ProMotion device and a 60 Hz device to confirm.

### 7.4 Audio

- Sounds are generated (oscillator beeps), no audio files. Port to `AVAudioEngine` tone nodes, or render the beeps to short files once and bundle them.
- Audio session category: ambient, so the game mixes with the player's music and is silent when the ringer switch is off.
- Keep the in-game mute toggle and save it.

### 7.5 Persistence

The prototype uses the `localStorage` key `fall-line-yeti.v1` (looks, difficulty, best scores, mute). On iOS:

- Store the same fields in `UserDefaults` under a versioned key, as one `Codable` struct.
- Later: iCloud key-value storage so looks and best scores follow the player between devices.
- Purchases are never stored only locally. StoreKit 2 is the source of truth for what the player owns.

### 7.6 Performance and thermals

- Pool and instance obstacles, decor and particles (section 10, step 3).
- Cap particle counts on older devices.
- Watch `ProcessInfo.thermalState`; at `.serious`, lower particle density and render scale before the frame rate drops.
- Profile with Instruments (Metal System Trace, Time Profiler) on the oldest supported device.

### 7.7 Accessibility

- Reduce Motion turns off bobbing, squash and stretch, and camera shake.
- VoiceOver labels on every menu button and customizer option. Runs themselves are not playable with VoiceOver.
- Gap bar color is never the only signal: the bar also shakes and the yeti gets closer on screen.

## 8. Code map

### 8.1 Prototype (`index.html`, single script)

| Section | Key names | Notes |
|---|---|---|
| Helpers and options | `$`, `clamp`, `lerp`, palettes, `DEF`, `SCHEMA`, `DIFFS` | Data only |
| Saved state | `S`, `load`, `save` | All `localStorage` access is wrapped in try/catch |
| Sound | `tone`, `sfx` | Oscillator beeps, no audio files |
| Model builders | `MAKE`, `makeTree`, `buildRider`, `buildYeti`, `pose` | Primitives only, no imported models |
| Scene setup | `initGL`, `resize`, `setView` | Sky, fog, lights, slope, decor, trail, particles |
| Game state | `G` | One mutable object |
| Simulation | `stepRun`, `stepCaught`, `stepIdle`, `step` | Fixed max dt of 34 ms |
| Render | `render` | Three camera modes: chase, customizer, game over |
| Flow and UI | `setState`, `startRun`, `gameOver`, `updateHud`, `buildFields` | States: `menu`, `custom`, `run`, `pause`, `caught`, `over` |
| Input | `wire`, `jump`, `duck` | Pointer and key handlers |

### 8.2 Proposed Swift layout (Approach A)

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

### 8.3 World conventions

- Rider stays at z = 0. The world scrolls toward +z. Forward is -z. RealityKit and SceneKit use the same right-handed, y-up axes as Three.js, so positions carry over unchanged.
- 1 unit is about 1 metre. Rider is about 1.5 units tall.
- The `world` group is tilted -0.13 rad on x to make the slope read as downhill.
- Fog runs 55 to 132 units and hides the spawn line at -135.
- The customizer and game-over screens show the 3D scene in the top 40% of the screen. The prototype does this with a viewport and scissor on one canvas; in Swift, use a second small 3D view or render to a texture.

## 9. Known issues and untested areas

- **Not hand-played on a phone.** Only an automated smoke test (menu, customizer, a run, game over) has been run. Difficulty and feel need a real tuning pass on an iPhone.
- **Close-yeti camera unverified.** The yeti was moved 1.7 units left of the rider so it stops blocking the view. That framing has not been checked at very small gaps or in a tall portrait screen.
- **Bottom-edge flicks.** A downward flick near the bottom of the screen can trigger iOS system gestures. The prototype does not handle this; see 4.1.
- **Prototype needs the network** for Three.js and fonts. The App Store build must work fully offline.
- **Customizer panel background** is `rgba(20,23,58,.99)` on purpose in the prototype. A fully opaque scrolling panel over the WebGL canvas blanked the canvas in headless Chromium. Prototype only; does not apply to a native build.
- **No real shadows.** Blob shadows only. Fine to keep on mobile.
- **Flakes have no use yet** beyond score.

## 10. Roadmap to the App Store

### Engineering

1. Decide Approach A or B (section 2) and create the Xcode project: bundle ID, team, portrait only, minimum iOS.
2. Port the simulation first, with no rendering, and write tests: the row generator always leaves a reachable line, swept collision never skips, gap math matches 5.3.
3. Pool entities instead of creating nodes per spawn.
4. Port rendering and the customizer, then compare against the prototype side by side on the same phone.
5. Add a debug overlay: speed, `prog()`, gap, safe line, fps, thermal state.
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

- App icon (1024 x 1024, no transparency) and a launch screen in the cozy palette.
- Screenshots for the required iPhone sizes, plus an optional 15 to 30 s app preview video.
- Privacy policy URL and App Privacy answers. Ad and analytics SDKs collect data and must be declared, along with their privacy manifests.
- App Tracking Transparency prompt only if an ad SDK uses the advertising identifier for tracking; otherwise serve non-personalized ads and skip the prompt.
- Age rating questionnaire (expect 4+).
- Export compliance: no non-exempt encryption (set `ITSAppUsesNonExemptEncryption` to NO).
- Reserve the name "Fall Line Yeti" in App Store Connect early.

## 11. Tuning cheat sheet

Names are from the prototype. In the Swift build the same values live in `Tuning.swift`.

| Want | Change |
|---|---|
| Thumb more or less sensitive | The `.6` (screen-width fraction) in the `pointerdown` handler in `wire` |
| Flicks easier or harder to trigger | `FLICK_PX` and `FLICK_MS` in `wire` |
| Snappier glide | Raise the `10` gain and `20` rate in the lane block of `stepRun` |
| More lanes or wider lanes | `LANE_MAX` and `LANE_W` (keep `LANE_MAX * LANE_W` under `HALF = 5.3`) |
| Easier rows | Raise the safe half-width `lerp(1.55, 1.2, p)` in `spawnRow` |
| Fewer forced jumps | Lower `0.1 + 0.42 * p` in `spawnRow` |
| Slower ramp | Lower `ramp` in `DIFFS` |
| Kinder yeti | Lower `soft` and `hard`, raise `rec` in `DIFFS` |
