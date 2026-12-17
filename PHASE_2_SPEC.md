# Abominable Snowboarder · Phase 2

**Character models and animation** | 12 December 2026

The rider and yeti now use articulated Three.js models. The game builds them locally from the player's saved choices. The update keeps the existing controls, hitboxes, jump timing, difficulty, scoring and save format.

![Rider and yeti in the mountain menu](docs/phase-2-preview.png)

*Software render of the menu scene with the default outfits. The preview omits the interface and particles. Lighting and textures are approximate.*

## What players see

| Moment | Rider | Yeti |
| --- | --- | --- |
| Menu | Bends into a riding stance on a curved board | Reaches toward the rider, with moving brows and mouth |
| Carve | Rolls the board onto its edge, shifts the hips and counterbalances with the arms | Runs with alternating feet, shoulder rotation and snow at footfalls |
| Jump and landing | Raises the arms, pitches the board and absorbs the landing through the knees | Keeps pursuing without changing the rider's jump or landing |
| Close chase | Remains visible through sharp turns and after hits | Stays to the left of the rider and extends the elbows as the gap shrinks |
| Game over | Swings upside down from the board | Lifts the rider and keeps its hand on the board edge |

## Model and motion details

The implementation lives in `web/index.html`. No model downloads, new dependencies or Swift changes are required.

- **Rider.** `deckGeometry` builds the upturned tips, sidecut and dark edge. `buildRider` adds boot straps, binding highbacks, a quilted jacket, mittens, a gaiter and a curved visor with a painted mountain reflection. The reflection is fixed to the lens.
- **Joints.** `pose` adjusts the hips, head, arms and elbows. `bendKnee` solves two 0.225 unit leg segments between each ankle and hip. The feet stay fixed to the deck. The deck follows the simulation height and adjusts for its rotated edge during carves and stumbles. The knees ease into tucks and absorb landings.
- **Yeti.** `coat` builds a contoured surface and a shared batch of tapered locks per body section. Vertex shading and a strand texture give the fur depth. `yetiPose` drives the stride, reach and expression. The feet move in opposite phases and the powder effect reuses the existing particle pool.
- **Customization.** The existing color palettes, three headgear options, three board designs, optional backpack and four yeti accessories remain available. Geometry and materials are cached across outfit changes.
- **Reduce Motion.** The characters retain functional turns, jumps, tucks and reach. Idle movement, stride bounce, footfall spray, preview rotation and the game-over swing are suppressed. Changes to the system preference take effect during the session.

## Verification

Run `node tests/scene.cjs` from the project root. It needs only Node and the bundled Three.js library.

| Check | Result |
| --- | --- |
| Menu geometry at 375 × 667, 390 × 844 and 430 × 932, plus both customization previews at small and large sizes | Passed |
| 36 headgear, board design and yeti accessory combinations, with motion enabled and reduced | Passed |
| Knee lengths, fixed ankle height, deck clearance, close-chase sight lines, capture grip, restart and thermal particle limits | Passed |
| Desktop Chrome WebGL at three iPhone viewport sizes, emulated touch controls, live Reduce Motion and saved outfits | Passed |
| Unsigned Debug build for generic iOS and comparison of bundled web files with source | Passed |
| Native app launch and menu rendering in WKWebView on the iPhone 17e Simulator | Passed |
| Live WebGL rendering, frame pacing and battery use on an iPhone | Pending |

The Node tests check the scene graph and camera using a stub renderer. The Chrome smoke test exercises WebGL, CSS layout and emulated touch input. Use the device checklist for physical touch and performance.

## Device acceptance checklist

1. Inspect the menu and both customization previews on a small iPhone and a Pro Max. Check the board tips, hat, goggles and horns for clipping.
2. Carve hard in both directions with the gap below 25%. Confirm the rider and approaching obstacles stay readable, including immediately after a hit.
3. Try a manual jump and a marked snow ramp. Land a grab and a 360, then try a fast-drop. Check for floating boots, a board sinking into snow, or a pose snapping on landing. See the controls and scoring in the [game spec](SPEC.md#52-jumps-ramps-and-tricks).
4. Let the yeti catch the rider. Check hand contact with the board and confirm the next run starts in a neutral stance.
5. Repeat with Reduce Motion enabled. Profile an extended run against the iPhone 12 target of 60 FPS before adding more geometry.

Visible breath, snow accumulating on clothing and live reflections remain optional follow-up effects. Measure the current build on hardware first.
