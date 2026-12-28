# Ganymede — Context

A deterministic **roguelike autobattler** rendered with raw WebGPU. The sim is a
pure Elm-style state transition; the renderer is a hybrid 2D-sprite + 3D-mesh
pass. (The repo began as a Game-of-Life computer — see `docs/adr/0001`, now
superseded; that lineage has been removed. All live code lives under `src`.)

## Domain glossary

- **World**: the immutable game state — all entity pools, the PRNG seed, the
  per-team score, and the generation counter. Advanced only by `update`.
- **Tick**: one `update({kind:"tick"}, world)` step; advances the sim by N
  generations. Pure and deterministic (seeded), so runs are replayable.
- **Ship** (`LightCycle`): a team unit. Has level (rank 1–5), hp, shield, mines,
  velocity/heading, and timers (fire, hit-flash, i-frames, boost, portal).
- **Team**: a color-identified faction. Ships of a team flock, merge, and share a
  score.
- **Rank / level**: a ship's tier (1–5). Drives stats _and_ AI depth — higher
  ranks steer, hunt, kite, and seek objectives more capably (L1 is a brawler).
- **Steering** (`flockSteer`): the per-ship acceleration = separation + alignment
  - cohesion + wander + pursuit/kite + player rally + objective-seeking, each
    weight gated by rank.
- **Bolt** (`Bullet`): an auto-aimed weapon projectile. **Mine**: an L3+ dropped
  proximity charge. **Shrapnel** (`Projectile`): fragments from a shattered rock.
- **Asteroid**: a drifting 3D hazard with hp; shatters into shrapnel.
- **Belt** (`world/belts.ts`, `StageScript.belts`): rocks that lie across the aisle of
  stages 1 to 3, with **ways** between them that the script names. Its rocks are moored:
  they do not drift, they break on the pilot and on nobody else, and they fall to dust,
  not to shrapnel.
- **Pickup**: a power-up, an icon in a dark drop that three bone talons hold
  (heal / shield / speed). **Heal pad**, **Portal**, **Team base**: fixed field
  furniture of the arena. A corridor draws none of it, so there it touches nothing.
- **Halfway fight** (`World.flip`): in stages 1 to 3 the window stops and its walls
  become an arena, so the furniture is there too. The picture of it is in
  `render/overlay/halfway.ts`: a sign burns, a ring lights the four edges, which stay
  lit while they wrap, and each ship of the ambush comes out of a seal.
- **Mini-boss** (`world/mini-boss.ts`): a boss of two forms in the middle of a stage.
  While it lives it is `World.boss`, so all that a boss has works for it; `boss.mini`
  is its script, and `bossSpec` gives the script of the boss that is here now. It comes
  up from below (`rise`), where nothing hurts it, and goes back there (`sink`) if its
  time runs out. Rocks, pads and portals do not touch it. **Father Dagon**
  (`world/dagon.ts`) is the one of stage 2: he holds the halfway fight open after the
  ambush is beaten, and the growth card comes after him.
  The **Hound of Tindalos** (`world/hound.ts`) is the one of stage 3: it does not
  come up, because a corner is its door. Its lines are `boss.runs`, and
  `stagePath.open` says how far out of a corner each body is. In its second form
  three ships share one bar.
  The **Piper of Azathoth** (`world/piper.ts`) is the one of stage 4. No halfway
  fight is there, so a `StageEntry` with `mini` brings it, and the window waits.
  `songOf` says which ring sounds next and when. The sim, the picture, the flute and
  the bots all read it, and none of them follows the music.
  The **Mi-Go** (`world/migo.ts`) is the one of stage 1, and an entry brings it too.
  `deadShipOf` says where its wreck is and how large. To the sim the wreck is two bones
  (`deadBones`), so each rule of a bone holds for it; `render/overlay/migo.ts` draws it
  as a dark hull of the pilot's own class.
- **Passage** (`render/passage.ts`, `runtime/passage.ts`): the four seconds from a stage
  that is won to the page of the next one. It is only a picture: no tick runs, and its
  last frame is the start of the next stage. The backdrop has an opening from the one
  place into the other (`Sight` in `shaders/background.wgsl`).
- **Weapon core**: the pickup that some formations of a stage leave. It raises the
  **weapon level** (1–5) of the run, which a death does not take. A run in the arena
  has none.
- **Gun** (`world/arsenal.ts`): what the pilot's ship fires on a stage, as data: one row
  for each hull and each path, one gun in it for each weapon level.
- **Path** (`world/paths.ts`): one of the two forms a hull can take, chosen once, on the
  way down to the third stage. It brings its own body and its own row of guns. The sim
  asks for it at the start of the stage, and gets the answer that the page kept
  (`givePath`). With no answer, a card asks.
- **Gear** (`hull/gear.ts`): what the pilot's hull shows of all that it carries, one
  channel for each. It is eased in the sim, but nothing in the sim reads it.
- **Cockpit line** (`cockpitLine`): the lower end of the field in a corridor. The
  pilot stays above it, and an enemy below it holds its fire.
- **Rally beacon**: a short-lived player command. Right-click / shift-click
  places a team-tinted beacon for the nearest living team; ships with enough
  fuel prioritize it before ordinary base-raid objectives.
- **Burst**: a transient FX event (explosion / detonation / muzzle / impact).
- **Instance**: one packed record in a GPU instance buffer (a sprite, a 3D rock,
  a shield). Each **instance layout** is the field schema for one pass.
- **FrameInstances**: one frame's packed instance arrays + counts — the single
  value the overlay hands the renderer. Built purely from the World (plus
  `now`), so the whole projection is testable without a GPUDevice.
- **Pass**: one GPU draw stage (background, sprites, 3D rocks, shields).
- **Pilot mods** (`world/augments.ts`, `pilotMods`): the derived per-run stat
  block — the sim's one answer to "what does the augment stack do to the
  pilot". Six compounding multipliers (hp/shield/cooldown/damage/regen/speed)
  plus the unlock/summon counts (fan barrels, nova rank, wing size). Derived
  from `AugmentStacks` on demand, never stored on the World; `bakeCaps` is the
  one hp/shield bake rule (level table × block, rounded).
- **Ship stats** (`ui/shipStats.ts`, `statsFor`): the UI read model answering
  "what does the HUD say about a ship of archetype A at rank N" — stat gauge
  rows, trait chips, counter relations, flavor, and the tier ladder. Derived
  from the same tuning the sim spawns from, so the hover card and codex never
  drift from the sim (or each other).

## Story

The theme is cosmic horror: doom, not victory. Keep new text to this canon.

- Ganymede is a thing asleep, not a moon. The light in its core is its dream.
- Four fleets fight over that light. A ship that stays too long is grown over.
  This is why hulls are bone, why upgrades grow, and why fleet ships return as
  enemies in the mid-stage brawls.
- The fleets know each boss by a callsign. Its first change of form shows its
  true name (`trueName`), and from then on it speaks in the pilot's head.
- The three bosses are locks that keep Ganymede asleep. The pilot learns this
  too late: the last kill wakes it. The codex must not reveal this.
- The pilot is number four, and records memos. Each hull has a pilot with a voice
  of its own. All four say the same words, but for one memo in stage 2 that is each
  pilot's alone. The Elder has no voice, so it takes the pilot's. The lobby has one
  sentence for each pilot, and says where the last one of that hull fell. The codex
  keeps the memos that the player heard, but none of the ending before its end.
- The two last bodies of a hull stay secret until the way down to the third stage: no
  menu shows them or names them before that (`metPaths`).
- The pilot stays and holds the door shut: the pilot is the fourth lock. The next
  run is number five.
- `src/ui/lines.ts` holds every line that is spoken. A mark (`src/runtime/marks.ts`)
  is a thing that the pilot did in this run, and it changes words only.
- A wreck (`src/runtime/wreck.ts`) is the ship of the last pilot who fell on a stage.
  The next pilot finds it, and it says one memo of the lost run.
- The trial card (`src/ui/trialCard.tsx`) is on the way down after the first boss: the
  recorder of number three, to play or to break. It speaks in the voice of the pilot who
  plays it. It changes words only. It is a trial, so it may go.
- CONTROL gives the orders. It is Nyarlathotep, and it wants the locks broken. It
  waits in the Black Court behind the third lock.

## Conventions

- Randomness is threaded as a `Seed` through the model — never `Math.random` in
  the sim. Determinism is load-bearing (roguelike replay).
- Sudden death stops reinforcements and base self-repair; docks still refuel,
  rearm, and restore shields so ships can sortie, but damaged bases stay damaged.
- `@onrails` (`result` / `maybe` / `pattern`) models error modes, nullables, and
  exhaustive dispatch as values — used at trust boundaries (GPU/asset init) and
  for genuine nullables (e.g. nearest-enemy lookup), not pervasively.
