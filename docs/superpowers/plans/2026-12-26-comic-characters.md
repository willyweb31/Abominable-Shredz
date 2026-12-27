# Comic-book characters: plan

**Spec:** docs/superpowers/specs/2026-12-26-comic-characters-design.md
**Goal:** inked, flat-shaded characters and two modern outfits. Rider first, then stop for Will's review.
**Tech:** plain JS, Three.js r128, no build step. Work on `comic-riders`; never push without asking.

## How
- `ink(who)` runs after a character is built. It swaps each `real()` material for a cached flat-shaded twin and
  adds a dark back-face hull to closed sculpts (`geometry.userData.solid`). Any character can use it later.
- Panels, pockets, zips and seams are drawn per pixel from the resting shape, so edges stay crisp and bend with cloth.
- `CLASSIC` holds the old defaults. Existing saves fill gaps from it, and unowned pack pieces fall back to it.

## Tasks
- [ ] 1. Saves and options (`web/index.html`, `tests/progression.cjs`): `panel` color, `hoodie` and `shell` jacket
      styles, light grey swatches, black board, `lines` graphic, new `DEF`, `CLASSIC`.
      Tests: a new player gets shell + helmet; an old save with missing keys keeps the old look; an old full save is unchanged.
- [ ] 2. Ink look on the rider: flat material, outline hull. Tests: outlines exist, share geometry and skeleton,
      cast no shadow, and changing outfits repeatedly does not grow the geometry cache.
- [ ] 3. Shapes: hoodie, shell, baggy cargo pants, beanie, helmet, gloves, boots, board art.
      Tests: both styles build with every headgear.
- [ ] 4. Check: full tests, screenshots (customize and mid-run, both outfits, a bundle), build time, triangles, draw calls.
- [ ] **Stop: show Will.**
- [ ] 5. After his OK: yeti, husky, other skiers; device check; README pictures.

## Review focus
- Night sections: ink and shadows still readable. - Dark jackets: outline and folds still visible.
- Backpack straps sit on the boxier jacket. - Racing jacket and bundles unchanged in design.
- Lost GPU context: materials come back.
