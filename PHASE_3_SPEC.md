# Abominable Snowboarder · Phase 3

**Draft for playtesting** · December 14, 2026

Give the player two reasons to tap **Run it back**. They might be six flakes away from a board they want, or one clean landing away from their first 3× combo.

The first playable build should let a new rider learn a grab, earn flakes in scored runs, unlock a board graphic and ride with it. Everything works offline. Prices and playtest targets below are proposals.

## 1. Teach the first descent

Start new profiles on **Blue Square**. On the first **Drop in**, offer **Learn to ride** and **Skip to run**. Keep the player's selected difficulty for their scored run. Returning players with an existing save go straight to normal play. Put **Practice** on the menu for everyone.

Use a short, scripted Blue course at 20 m/s. Keep the yeti visible at a safe distance. Disable random rows, snowballs, power-ups and capture. Show one cue at a time above the rider, clear of the landing area.

| Course marker | What happens | Player cue |
|---|---|---|
| 0–80 m | Start centered. A flake trail leads one lane left and back to center. | “Slide to follow the flakes.” |
| 140 m | A low log crosses the route. | “Flick up to jump.” |
| 220 m | A gate spans the route. | “Flick down to tuck.” |
| 300 m | Guide the rider onto a centered, marked ramp. Briefly hold the action at takeoff so the player can lift their thumb and flick again. | “Flick up in the air to grab.” |
| 420 m | A second centered ramp gives the player a chance to earn 2×. Keep the landing clear across the slope because spinning also steers. | “Flick sideways in the air to spin.” |
| 500 m | Show the best landed trick and explain the chase. Offer **Start run** and **Practice again**. | “Crashes let the yeti catch up. Land tricks on consecutive ramps for bonus points.” |

The course takes 25 seconds at full speed. Show cues before each obstacle. Slow down for the first attempt, then offer **Try again** or **Continue** after a miss. During a teaching hold, freeze simulation and trick timers, accept the requested gesture and keep **Skip** available. Practice uses the real gestures, landing rules and Reduce Motion settings.

Label the session **Practice**. Its flakes and score stay in practice. Completing or skipping dismisses the automatic offer. An interruption pauses the lesson. Starting a real run clears every practice entity, counter and input.

## 2. Earn and bank flakes

Keep the existing rewards. A pickup earns **1 flake**, a landed grab **2** and a landed 360 **3**. All difficulties pay the same. A failed trick earns zero. There is no entry cost or penalty for getting caught.

| Screen or event | Behavior |
|---|---|
| Riding | The HUD shows flakes earned this run. The saved balance stays separate. |
| Caught or **End run** | Finalize once, add this run's flakes to the wallet and update the best score for the selected difficulty. Use “Run ended” for a voluntary finish. |
| Results | Show distance, flakes earned, combo bonus, final score and updated balance. Keep **Run it back** primary. Link **Customize** to the next affordable item or show the shortfall. |
| Pause or background | Freeze the run. Resume without crediting it twice. A force quit before settlement loses the unfinished run's earnings. |
| Menu and Customize | Show the same saved balance. Spending never changes past scores. |

### Set prices from the slope

In a sample of 1,000 generated Blue courses, the median number of trail flakes was **20 by 250 m** and **43 by 500 m**. The middle 80% of courses offered 30 to 55 by 500 m. These estimates count pickups placed by the row generator at revision `964b736`. Actual earnings depend on the player's route and landed tricks.

A rider who picks up 8 flakes and lands one grab earns 10. Two such runs buy the first board graphic. Target a first unlock within **one to three scored runs**. Adjust the entry price after watching new players ride.

## 3. Unlock cosmetics in Customize

Keep all existing looks free, including all skin tones, colors and currently available accessories. Add six new choices to the Rider and Yeti tabs. Each item changes appearance only. Players can save for any item in any order.

| Item | Slot | Visual treatment | Flakes |
|---|---|---|---:|
| Switchback | Board graphic | Bold zigzag across the deck | 20 |
| Summit beanie | Rider headgear | Two contrasting bands and a bright pom | 45 |
| Glacier goggles | Yeti headwear | Oversized blue lenses pushed above the brows | 75 |
| Patrol pack | Rider extra | Red pack with a reflective diagonal strap | 120 |
| Aurora | Board graphic | Teal and violet ribbons from tip to tail | 180 |
| Summit crown | Yeti headwear | Gold peaks with a snowflake crest | 300 |

Tap a locked option to preview it on the model. Show the price and remaining balance, then require **Unlock & equip** to spend. If short, show “6 more flakes” and disable the purchase. Dismissing the preview restores the equipped look. Owned items equip freely.

**Randomize** draws only from free and owned choices. **Reset** restores the default outfit and keeps all unlocks and flakes. Announce each option's name, price and ownership through its accessibility label. Check new headwear against the camera in the menu, chase and capture poses.

## 4. Reward clean ramp combos

Land a completed trick on consecutive marked ramps to multiply **trick points only**. The multiplier never increases wallet payouts, distance points or trail pickup points. A player can still earn the existing base reward on a manual jump.

| Consecutive ramp landings with tricks | Multiplier | Grab points | 360 points |
|---|---:|---:|---:|
| First | 1× | 20 | 30 |
| Second | 2× | 40 | 60 |
| Third and later | 3× | 60 | 90 |

- Count one trick per jump, on landing. Either trick and either spin direction qualify. Use the existing timing of 0.27 seconds for a grab and 0.37 seconds for a 360.
- A missed ramp, a ramp landing without a completed trick, a failed trick, a fast-drop or a damaging hit breaks the chain. A shield or hot wax prevents a damage reset. A canceled ramp trick still fails the landing requirement.
- Ordinary steering, tucks, clean manual jumps and successful manual tricks preserve the chain without advancing it. There is no countdown between ramps. Pause freezes progress. A new run starts at zero.
- Show a compact “2× combo” beside the flake count and a landing message such as “360 · +3 flakes · +30 bonus”. Keep the multiplier visible with Reduce Motion enabled.

**Final score = whole metres + 10 × run flakes + combo bonus.** Each qualifying landing adds only the extra points above 1× to the bonus.

For example, at 500 m the rider has collected 18 trail flakes and landed a grab, a 360 and a grab on successive ramps. Those tricks add 7 flakes and 0 + 30 + 40 bonus points. The wallet gains **25 flakes** and the score is **820**. Buying Switchback from a starting balance of zero leaves **5 flakes**.

## 5. Build order

| Step | Implementation | Ready when |
|---|---|---|
| 1. Save and settle | Extend `S`, `load` and `save`. Route capture and voluntary finish through one run settlement function. | The same finish cannot pay twice. A relaunch shows the correct balance. |
| 2. First unlock | Connect Switchback to `SCHEMA`, `deckGeometry`, `buildFields` and the results screen. | A player can earn, preview, unlock, equip and ride with the board after a restart. |
| 3. Combos | Track the launch source in `takeOff`, resolve ramp misses in `stepRun` and award bonuses in `finishTrick`. Clear the chain in `resetWorld`. | The example run scores exactly 820. Existing jump physics and collision rules still pass. |
| 4. Practice | Use a practice flag within the current run and pause states. Substitute scripted rows for `spawnRow` and reuse the normal touch handlers. | A player can finish, skip or replay without changing their wallet, best scores or chosen difficulty. |
| 5. Finish and tune | Add the other five cosmetics through `buildRider`, `buildYeti` and the deck builder. Test on phones. | All six fit the camera. First-time players can discover tricks and buy an item unaided. |

### Save compatibility

Keep the existing `fall-line-yeti.v2` key in the browser and iOS shell. Add a nonnegative integer `wallet`, a deduplicated list of stable item IDs in `owned` and a `tutorialSeen` flag. Preserve v1 and v2 outfits, names, mute preference, difficulty and best scores. Old saves start with zero banked flakes because scores mix distance and flakes. Never infer a balance from a score.

Validate ownership and funds at confirmation. Save the debit, ownership and equipped choice together. Disable repeat taps while saving. On failure, keep the previous state and offer a retry. The current iOS bridge posts saves without confirmation and injects a launch snapshot. Add a save acknowledgment and refresh the snapshot before a WebKit process reload so a completed unlock survives recovery.

## 6. Release checks

- **Automated** · Extend [the scene tests](tests/scene.cjs) and add progression tests for migration, insufficient funds, exact-price purchases, duplicate taps, failed saves, repeated run settlement, combo breaks, the 3× cap and practice isolation. Run with Reduce Motion on and off.
- **Device** · Test small and large iPhones, backgrounding, WebKit recovery, offline relaunch and safe-area layout. Check the existing 60 FPS target on iPhone 12 during a sustained run with new cosmetics equipped.
- **Playtest** · Watch five new players without coaching. Aim for four to land a practice trick, four to afford Switchback within three scored runs and four to unlock and equip an item unaided. Record actual first-purchase time and where players miss gestures. Use the results to revise cues and prices before expanding the catalog.

Terrain changes, new yeti attacks, leaderboards, ads and real-money purchases remain outside Phase 3. See the [game spec](SPEC.md) for the existing mechanics and [Phase 2](PHASE_2_SPEC.md) for character and device checks.
