# Abominable Snowboarder · Phase 4

**The mountain and the chase** · Draft · December 14, 2026

Give players a destination they can see coming. At 450 m the open sky gives way to pine silhouettes. At 500 m the rider passes the first trail sign, the trees close in and a ribbon of flakes bends between two trunks. On the next run, reaching the forest is a goal even before the player cares about a high score.

Build on [Phase 3](PHASE_3_SPEC.md). Preserve its practice course, one trick per jump, combo rules, wallet and prices. All three trail ratings cover the same mountain. The selected rating still controls speed, row spacing, damage and recovery.

## 1. One continuous descent

| Distance | Section | What changes | First decision |
|---|---|---|---|
| 0 to 499 m | Alpine Summit | Keep the warm sky, open banks and familiar marked ramps. | Follow the flakes or line up an early trick. |
| 500 to 999 m | Pine Forest | Tall spruce, broken shadows and alternating clearings. Fallen logs replace some rocks. | Carve through a gap or jump a log to hold the line. |
| 1,000 to 1,499 m | Frozen Canyon | Layered blue walls frame short chutes. Frosted edge markings identify slick patches. | Stay on grippy powder or take a straighter route over ice. |
| 1,500 to 1,999 m | Ski Resort | Pass cabins, a lift crossing and a flagged slalom. Keep lift supports outside the trail. | Tuck under a banner or take the wider route past a moving skier. |
| 2,000 to 2,499 m | Avalanche Zone | A powder cloud rolls down the far ridge. Snow gusts alternate with clear stretches. | Read the next opening from the marker poles before the gust arrives. |
| 2,500 m onward | Night Mountain | An illuminated arch opens onto dark pines, glowing edge markers and northern lights. | Link familiar forest, canyon and resort sections under night lighting. |

After the arch, alternate 500 m sections without repeating the same layout twice in a row. Keep the night palette, existing top speeds and score rules. Rotate the obstacle patterns and scenery instead of increasing speed indefinitely. Show the furthest section reached beside the distance on results.

### How long players have to react

The table estimates seconds from the start of the run. It uses the current speed curve at 60 simulation steps per second with no crashes or hot wax. Compare these estimates with actual play in the beta.

| Trail | Forest | Canyon | Resort | Avalanche | Night |
|---|---:|---:|---:|---:|---:|
| Blue | 22.8 | 42.1 | 58.8 | 73.7 | 88.4 |
| Black | 19.4 | 35.0 | 48.2 | 60.2 | 72.1 |
| Double Black | 16.4 | 29.5 | 40.5 | 50.5 | 60.5 |

Show the next landmark 50 m before the boundary. Blend sky, fog and light over the last 50 m and the first 50 m of the next section. Combine the existing distance toast and section name, for example **500 m · Pine Forest**. Give trick feedback priority. Keep all transitions playable without a camera cut, loading screen or speed reset.

## 2. Terrain that changes a decision

Introduce one feature at a time. Keep the first two obstacle rows after a boundary familiar. Replace existing rows when adding features so difficulty stays comparable between sections.

| Feature | First tuning pass | Fairness rule |
|---|---|---|
| Forest clearing | Bend the flake trail one lane over each of two rows, then open into a marked ramp. | Keep the normal ramp approach and landing clear. Reuse the scheduled ramp so combo opportunities stay consistent. |
| Canyon chute | Frame two or three rows with rock faces. Leave a corridor at least three lanes wide. | Taper the entrance over two rows. Use visible obstacles for boundaries. Never silently change thumb sensitivity or clamp the rider sideways. |
| Ice | Place a 15 to 25 m strip in one lane. While grounded on it, ease lateral velocity toward the target at 14/s versus the current 20/s. Restore normal response when leaving it. | Keep an adjacent powder route open. Exclude ramp approaches, landing zones, mandatory jumps and tucks. On Blue, start with visual ice only. |
| Resort crossing | Use one moving skier and a gate on separate rows. Show the skier's approach from outside the intended line. | Check its whole movement path against the open route. A lift chair never collides with the rider. |
| Powder gust | Tint the distant ridge and add edge spray for up to two seconds. | Keep hazards, flakes, attack markers and the nearest 70 m clear. Use static ridge haze under Reduce Motion. |

The avalanche is a distant event for this phase. A second pursuer or a new failure condition would compete with the yeti gap. Defer physical rollers until the deck, shadow and collision system can all sample the same changing snow surface.

## 3. Make the yeti readable

Give the yeti a choice of three moves. Each move spends one existing throw opportunity. A single scheduler owns the warnings, impacts and recovery so moves cannot overlap.

| Move | When it can occur | Warning and escape | Consequence |
|---|---|---|---|
| Targeted snowball | Current move, all ratings | Keep the 1.1 s warning at the original target. Steer outside the ring or jump above the existing threshold. | Existing snowball damage. |
| Split throw | From the canyon on Black and Double Black | Show two stationary numbered rings for 1.4 s. Aim at two different lanes and leave a reachable unmarked opening. Both land together. | At most one snowball hit. |
| Close swipe | From the forest on Black and Double Black, with the gap at or below 25% | Raise one arm and mark a 2.4 m wide strip around the rider's position for 1.2 s. Show **Move or jump**. Lock the target when the warning starts. | Resolve once. Outside the strip or at least 0.6 m above the snow is safe. A hit costs half a soft hit and uses normal stumble and protection. |

- Keep Blue on single throws during initial testing. On harder trails, follow each special move with at least one ordinary throw. Allow at most one swipe per close chase. Re-arm it only after the gap recovers past 45%.
- During practice, stumble, invulnerability, hot wax or an active warning, skip new attacks. If the rider takes damage before impact, cancel pending attacks. A shield absorbs one impact. Use the same hit and combo handling as other hazards.
- Before starting any warning, test the predicted route through impact and recovery. Skip an unsafe attack. Avoid forced actions and protect the full approach, flight and landing of a marked ramp. Never shift a locked target to chase a late dodge.
- Preserve warning shapes and text with sound off. Replace pulses and camera shake with steady markers under Reduce Motion. Freeze countdowns on pause. Clear all markers and pending impacts on capture, restart or return to the menu.

## 4. Build order

1. **Prove the first transition.** In [web/index.html](web/index.html), select the section for a generated row from its course position, `G.dist - z`. At a rider distance of 420 m, a row at `z = -100` belongs to the forest. Use rider distance for the HUD and lighting. Never change an existing obstacle when the rider crosses a boundary.
2. **Build the scenery once.** Extend [web/alpine.js](web/alpine.js) with section palettes and pooled scenery. Reuse the 150 m scrolling terrain, instanced trees and existing particle budgets. Vary the placement by course distance. Reset scenery, lights and fog to Summit for the menu, practice and restart.
3. **Add the layouts.** Extend `spawnRow` with section templates. Preserve `G.pathX`, the reachable lateral shift and the hot wax runway calculation. At 65 m/s a centered ramp needs about 67 m from lip to the next row, including the current 8 m buffer. Keep flake payouts and spawn probabilities unchanged.
4. **Add the moves.** Extend `throwBall`, `stepRun`, `hit` and `yetiPose`. Separate the warning target from the animated hand. Show section, upcoming row, attack type and impact time in the debug overlay. Give gameplay and scenery separate random seeds for reproducible failures.

## 5. Ready for the device beta

| Check | Acceptance target |
|---|---|
| Generated courses | Replay 1,000 seeds per rating through 3,500 m. Simulate steering, airtime, tuck, ice, moving obstacles and marked attack windows. Record the seed, distance and inputs for every case without a reachable escape. Resolve all reproducible failures. |
| Boundaries | Exercise every transition while airborne, boosted, paused and close to capture. Verify one section announcement, uninterrupted combo and no duplicate payout. End a run near a boundary and use the last playable distance for its section. |
| Chase | Force each move at both trail edges and in the center. Verify one impact maximum, valid escape, shield behavior, fast-drop, pause and cleanup. Repeat at 30, 60 and 120 simulation steps per second. |
| Readability | Replay representative sections on small and large phones in both motion settings. Have five testers try the two special moves. Aim for four to identify a valid escape after seeing each warning twice. |
| Performance | Compare Summit and Night on the same iPhone before adding further effects. Stop adding scenery if transitions hitch or memory grows on each repeat. Use the [Phase 5 measurements](PHASE_5_SPEC.md) to decide what to simplify. |

If the new terrain feels unfair, keep the visual section and disable its traction change or special move independently. Preserve the six destinations while tuning the harder rules.
