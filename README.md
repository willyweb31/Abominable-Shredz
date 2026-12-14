# Fall Line Yeti

A 3D endless snowboard runner for iPhone. The game is a self-contained web page (`web/`) that runs in a native iOS shell (`ios/`). Nothing loads from the network.

## Run it

- **On iPhone or in the Simulator:** open `ios/FallLineYeti.xcodeproj` in Xcode, pick your team under Signing & Capabilities, change the bundle ID from `com.example.FallLineYeti`, and run.
- **In a browser:** `npx serve web`, then open the address it prints (use the LAN address on a phone). Add `?debug` to the URL for the debug overlay.

Run `node tests/scene.cjs` to check camera framing, game states and motion settings without installing dependencies. The tests use the bundled Three.js scene graph and stub the GPU. Verify rendering and frame rate separately on an iPhone.

See [the game spec](SPEC.md) for tuning and the App Store roadmap, and [Phase 2](PHASE_2_SPEC.md) for the character preview and device checks.
