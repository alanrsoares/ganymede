# The Black Court: the walk and the fight

Stage 4 is built as this document says: the place, the three bodies, the walk, the set piece and the attacks. The numbers are in `src/world/stages.ts` (`STAGE_FOUR`) and `src/world/court.ts`.

Positions are cells along the stage. The window moves about 21 cells in a second.

## Decided

- One fight with one health bar. The bar says CONTROL, then Nyarlathotep.
- CONTROL lies to the pilot one time, in the set piece. The lights never lie.
- The Yellow Monk's pool of light stops shots.
- The Howler has no face. Its sign is the red tentacle, so its sky stays a dark violet, and only the cracks and the glyphs are red.

**One rule for the whole stage: light on the stone warns, light on the floor is safe.** A glyph column fills from bottom to top. When it is full, that obelisk acts. The sign is the fill and not the colour, so it also works in the safe palette.

## The walk (length 1,180 → 2,240, about two minutes with the stop)

| Cells       | Beat              | What happens                                                                                                       |
| ----------- | ----------------- | ------------------------------------------------------------------------------------------------------------------ |
| 0–120       | The order         | An empty aisle. CONTROL speaks, with no radio sound: it is in the pilot's head.                                    |
| 120–480     | The procession    | Two ranks of lancers in step, one on each side. Wasps cross.                                                       |
| 480–820     | The priests       | A seer on each side, a cyclone between them, leeches at the walls.                                                 |
| 820–1,080   | The seal          | A caller sings in the centre. Lines of seers cross in front.                                                       |
| 1,080–1,180 | A breath          | No enemies. The elder gate stands at 1,080.                                                                        |
| 1,180–1,560 | The guard         | Two bastions, then four reapers of rank 4. One side of the aisle fires at a time, so the pilot learns the columns. |
| 1,560–1,860 | The last offering | A lotus, then five lancers of rank 3 in a V.                                                                       |
| 1,860–1,940 | A breath          | No enemies. One shield. The window slows down.                                                                     |
| 1,940       | **The Orders**    | The window stops on a landing for about 27 seconds.                                                                |
| 1,960–2,240 | The empty steps   | No enemies. The three eyes open in turn. Then the boss comes.                                                      |

### The set piece: The Orders

CONTROL was the voice on the radio for three stages. Here it tells the pilot where to stand. The columns on one side fill for 1.5 seconds. Then those obelisks send level rows of shots across their half of the aisle.

- Orders 1 to 3 are true. The voice and the light agree.
- Order 4 is the lie. The voice says left, and the left columns fill.
- Orders 5 and 6 have no voice, and they come faster. Only the light is left.

The safe place is always the half with no light, so a pilot who ignores the voice can win.

### Radio lines

The owner approved these lines on 2026-12-26. The clips are in `src/assets/audio/voice/court-*.ogg`. The voice model is for non-commercial use only, so record them again before the game is sold.

| When             | Line                              |
| ---------------- | --------------------------------- |
| Cell 0           | CONTROL: The lock is open. Walk.  |
| The window stops | CONTROL: Stop. Stand where I say. |
| Orders 1 and 3   | CONTROL: Stand left.              |
| Order 2          | CONTROL: Stand right.             |
| Order 4, the lie | CONTROL: Good. Left again.        |
| After the lie    | CONTROL: That was the last order. |
| The empty steps  | CONTROL: I can see you now.       |

## The fight: one bar, three masks

The light on the floor always belongs to the next row that comes to the pilot. A row takes its light with it, and the light of the row after it shows only behind it. So a pilot who goes where the light is, is never hit. `test/stage-court.test.ts` flies the slowest hull that way.

The numbers are shares of the bar. No new shots start while the mask changes.

**Pharaoh, 1.0 to 0.6: he gives orders.** The court is gold and in full order.

| Attack                 | Warning                                                           | Shots                                                                             | Safe place                                  |
| ---------------------- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------- |
| The rank (1.0)         | One lane on the steps lights for 1 second. His hand points to it. | A level row comes down from the top edge with one gap.                            | The lit lane                                |
| Crook and flail (0.82) | Columns fill at different heights, left and right.                | Short rows come from both walls like the teeth of two combs. Two escorts, as now. | Between two teeth, then one step up or down |

`spread` and `curtain` are fans from the body, and their gaps get wider with distance. A rank is straight, and its gap keeps its size.

**Yellow Monk, 0.6 to 0.2: he prays, and the light goes.** The court goes dark. The dark never hides shots, pickups or the pilot.

| Attack                  | Warning                                                                           | Shots                                                                     | Safe place                                                |
| ----------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | --------------------------------------------------------- |
| The doors (0.6)         | His sleeves open. A pool of light starts to show on the steps, 1.5 seconds early. | Two curved walls leave the sleeves and close on the centre.               | In the pool, which stops shots. It moves every 5 seconds. |
| The rows of teeth (0.4) | The rows open in turn, from the lip inward.                                       | Each row sends one burst at the place where the pilot was when it opened. | Move after each row                                       |

`vortex` and `spiral` turn, and the pilot follows a gap round the boss. Here nothing turns. The pilot goes from place to place.

**Howler, 0.2 to 0: no orders, only ruins.** The obelisks are split. The two attacks take turns, and the lunge stays.

| Attack   | Warning                                             | Shots                                                                                | Safe place                                                  |
| -------- | --------------------------------------------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| The fall | A shadow grows on the steps for 1.5 seconds.        | The top of an obelisk falls. It hurts what it hits, then lies there for 2.8 seconds. | Out of the shadow, then behind the stone, which stops shots |
| The howl | It rears back. The long tentacle leans to one side. | A thick ring grows from the neck with one gap.                                       | The side away from the tentacle, or behind the stone        |

The `ring` of stages 2 and 3 has ten shots with equal gaps. The dead star of stage 2 also stops shots, but it pulls the ship in.

## Where it is in the code

| Part                                                  | File                                   |
| ----------------------------------------------------- | -------------------------------------- |
| When each attack comes, where, and what warns of it   | `src/world/court.ts`                   |
| The shots, the pool and the stone that stop shots     | `src/world/tick/court.ts`              |
| The stop of the window                                | `landingStep` in `src/world/scroll.ts` |
| The lunge that stops above the pilot                  | `src/world/boss-motion.ts`             |
| The lines, by cells or by the time since the stop     | `src/ui/lines.ts`                      |
| Lanes, pool, shadow and stone, and how the body warns | `src/render/overlay/court.ts`          |
| The columns that fill, and the three eyes             | `src/shaders/background.wgsl`          |

To look at a moment: `bun run look 4:landed+245 4:boss@0.8+30`. To measure the stage: `bun run sweep --stage=4`.
