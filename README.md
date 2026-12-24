# Abominable Shredz

**[Play it in your browser](https://willyweb31.github.io/Abominable-Shredz/)**, free, on a phone or a computer.

Formerly *Fall Line Yeti*, then *Abominable Snowboarder*. Internal names (the Xcode target, folders, save keys and the placeholder bundle ID) keep the old name on purpose: renaming save keys would hide existing saves.

A 3D endless snowboard runner for iPhone. The game is a self-contained web page (`web/`) that runs in a native iOS shell (`ios/`). Nothing loads from the network.

## Run it

- **On iPhone or in the Simulator:** open `ios/FallLineYeti.xcodeproj` in Xcode, pick your team under Signing & Capabilities, change the bundle ID from `com.example.FallLineYeti`, and run.
- **In a browser:** `npx serve web`, then open the address it prints (use the LAN address on a phone). Add `?debug` to the URL for the debug overlay.

Run `node tests/challenge.cjs` to check yeti prints and challenge links, `node tests/scene.cjs` to check camera framing, game states and motion settings, `node tests/progression.cjs` to check saves, flake settlement, unlocks, combos and practice, `node tests/mountain.cjs` to replay seeded courses through all six sections and every yeti move (pass `1000 3500` for the full spec pass), `node tests/release.cjs` to check Game Center reporting, best distance and the First Chair Pack's ownership rules, and `node tests/flow.cjs` to check close calls, Full Send, trick strings and goals. `node tests/settings.cjs` checks settings, accessibility options and the policy pages, and `node tests/ready.cjs` lists what is still missing before an App Store upload. None of them need dependencies installed. The course replays are the slow part: `node tests/mountain.cjs 150 3500 black 60` runs one rating at one step rate, so several can run side by side, and `rules` in place of the rating skips the replays. The tests use the bundled Three.js scene graph and stub the GPU. Verify rendering and frame rate separately on an iPhone.

## Policy pages

The privacy policy, terms, accessibility and support pages live in `web/legal/`. The game opens the bundled copies from Settings, and the App Store listing links to the same files online.

## Game design and roadmap

See the [game spec](SPEC.md) for current controls, tuning and architecture. The later drafts describe planned work.

| Phase | Focus | Status |
|---|---|---|
| [2 · Characters](PHASE_2_SPEC.md) | Rider and yeti models, animation and camera framing | Implemented, device checks pending |
| [3 · Progression](PHASE_3_SPEC.md) | Practice, flake wallet, unlockable cosmetics and trick combos | Implemented, device checks and playtest pending |
| [4 · Mountain](PHASE_4_SPEC.md) | Six trail sections, terrain changes and new yeti moves | Implemented; device and playtest checks pending |
| [5 · iPhone beta](PHASE_5_SPEC.md) | Device performance, Game Center and TestFlight | Code done (Game Center, privacy manifest, frame timing); signing, App Store Connect, device passes and TestFlight pending |
| [6 · Release](PHASE_6_SPEC.md) | Optional cosmetic pack, App Store submission and launch checks | Code done (StoreKit pack, local StoreKit config); App Store setup and submission pending |
