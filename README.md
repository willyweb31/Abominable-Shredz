# Abominable Shredz

One mountain. One yeti. No brakes.

**[Play it in your browser](https://willyweb31.github.io/Abominable-Shredz/)**: free, on a phone or a computer, with nothing to install.

[![The Abominable Shredz home screen: a giant yeti with glowing eyes looms over a snowboarder under the northern lights](docs/menu.jpg)](https://willyweb31.github.io/Abominable-Shredz/)

Abominable Shredz is a 3D endless snowboard runner. Dodge trees and snowballs, hit ramps, and string tricks together while a yeti chases you downhill. Every crash lets him close the gap. When he reaches you, the run is over.

## Features

- Three trail ratings: Blue, Black and Double Black
- Six trail sections: Alpine Summit, Pine Forest, Frozen Canyon, Ski Resort, Avalanche Zone and Night Mountain
- Grabs, backflips and 360s that chain into combos, plus a Flow meter that fills up to a Full Send
- Riders, boards and outfits to unlock
- Challenge links that send a friend the same mountain and a distance to beat
- A practice run, plus options for larger text, higher contrast, reduced motion and on-screen buttons

## Controls

| Action | Touch | Keyboard |
|---|---|---|
| Steer | Slide left or right | Left / Right, or A / D |
| Jump | Flick up | Up, W or Space |
| Tuck | Flick down | Down or S |
| Grab, in the air | Flick up again | Up, W or Space |
| 360, in the air | Double tap, or flick sideways | Q or E |
| Full Send, when Flow is full | Tap | F or Enter |
| Pause | Pause button | P or Esc |

## How it's built

- **Plain JavaScript and [Three.js](https://threejs.org/) (r128).** There is no framework and no build step. Three.js and the home screen's font, Josefin Sans, are bundled, so the game makes no calls to outside services.
- **Mostly generated in code.** The scenery, yeti, other outfits, sound effects and music are all made at runtime. The one imported 3D model is the starting rider, in the hoodie and beanie. It is sculpted in Blender and packed into `web/glacier.js`.
- **Seeded courses.** The same seed always builds the same mountain, which is what makes challenge links and replay tests possible.
- **One codebase, two targets.** The `web/` folder is the whole game. An iOS app in `ios/` wraps the same folder and adds haptics and Game Center. It has not been released.

| Path | Contents |
|---|---|
| `web/` | The game, its bundled Three.js and font, and the policy pages |
| `ios/` | The Swift app that wraps the game |
| `tests/` | Automated checks that run in Node |
| `blender/` | The starting rider's Blender files, and `pack.py`, which packs the model for the game |
| `v1-2d-canvas.html` | The first version, a 2D prototype |

## Run it locally

```sh
npx serve web
```

Open the address it prints. Add `?debug` to the URL for a performance overlay.

To run the iOS app, open `ios/FallLineYeti.xcodeproj` in Xcode, choose your team under Signing & Capabilities, change the bundle ID and run. The project keeps the game's original name, *Fall Line Yeti*, internally.

To change the starting rider, export it from Blender over `blender/Glacier-Mobile.glb`, keeping the bone and material names, then pack it again:

```sh
/Applications/Blender.app/Contents/MacOS/Blender --background --disable-autoexec --python blender/pack.py
```

## Tests

The tests need only Node, with nothing to install. They run the real game code with the graphics stubbed out, so rendering and frame rate still need checking on a device.

| Command | Checks |
|---|---|
| `node tests/scene.cjs` | Camera framing, game states and motion settings |
| `node tests/flow.cjs` | Close calls, Full Send, trick strings and goals |
| `node tests/progression.cjs` | Saves, unlocks, combos and practice |
| `node tests/challenge.cjs` | Challenge links |
| `node tests/settings.cjs` | Settings, accessibility options and policy pages |
| `node tests/look.cjs` | Outfits, older saves and character materials |
| `node tests/figure.cjs` | Rider proportions, and coats staying clear of the legs |
| `node tests/twirl.cjs` | Customize: turning, tilting and zooming the character |
| `node tests/park.cjs` | Park rider: sleeves, hood, pockets, lift pass, stance and grab reach |
| `node tests/model.cjs` | Starting rider's model: colors, fit on the bones and fallback |
| `node tests/release.cjs` | Game Center reporting and cosmetic pack ownership |
| `node tests/mountain.cjs` | Replays seeded courses through every section and yeti move (slow) |

For a quicker course replay, pass seeds, distance, rating and step rate: `node tests/mountain.cjs 50 1500 black 60`.

## Feedback and policies

Found a bug or have an idea? [Open an issue](https://github.com/willyweb31/Abominable-Shredz/issues).

[Privacy](https://willyweb31.github.io/Abominable-Shredz/web/legal/privacy.html) · [Terms](https://willyweb31.github.io/Abominable-Shredz/web/legal/terms.html) · [Accessibility](https://willyweb31.github.io/Abominable-Shredz/web/legal/accessibility.html) · [Support](https://willyweb31.github.io/Abominable-Shredz/web/legal/support.html)
