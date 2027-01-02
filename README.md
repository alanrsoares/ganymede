<div align="center">

# Ganymede!

**Cosmic horror arcade shooter.** Fly down into a moon that is alive, asleep and
dreaming. Or set four fleets on each other, and watch.

[![Play](https://img.shields.io/badge/▶%20play-live-3fd8ff?style=for-the-badge)](https://alanrsoares.github.io/ganymede/)
&nbsp;
[![Deploy](https://github.com/alanrsoares/ganymede/actions/workflows/deploy.yml/badge.svg)](https://github.com/alanrsoares/ganymede/actions/workflows/deploy.yml)
[![Bun](https://img.shields.io/badge/Bun-1.5-fbf0df?logo=bun&logoColor=black)](https://bun.com)
[![WebGPU](https://img.shields.io/badge/WebGPU-enabled-005a9c)](https://caniuse.com/webgpu)

<img src="docs/hero.png" alt="Ganymede: four AI fleets battling around the central gravity well" width="820" />

</div>

> Needs a WebGPU browser: Chrome/Edge 113+, or Safari 18+ with WebGPU enabled.

A deterministic WebGPU space autobattler, with an arcade mode.

## Modes

The game opens with five seconds of static, the elder sign and an eye
(`src/ui/opening.ts`). One press of anything skips them, and turns the sound on.
They do not play for a player who asks the system for less motion, nor when a
shortcut of the installed app names a mode.

- **Autobattle**: 2–4 AI teams fight around a central gravity well, raiding each
  other's bases, until one team remains. The elder sign means safe: a base stands
  on one that mends its own ships' shields and pushes intruders out. Adjust speed
  and reinforcements, take control of a ship, or set a rally point.
- **Arcade**: pilot one ship through escalating enemy waves and set a high score.
  Pick a pilot and a difficulty (Easy / Normal / Hard / Endless); each tier sets
  enemy pressure and lives. The lobby opens on your last choice, so a run is two
  presses from the title. Your five best runs per difficulty persist in the
  browser: the lobby shows the best one, and the codex lists them all.
  **Daily** is an arena run whose waves and growth offers change each day. Its
  board is empty again at midnight.
  Kill fast, one after another, to build a chain: it multiplies your
  score up to ×5. Let an enemy shot pass close to your hull and the graze gives
  you fuel. Feats are goals that last between runs; the codex lists them, and
  plays again each memo that you heard from a pilot.
  Leave whenever you like: the run is kept, and **Resume** on the title screen flies it
  on. It is one slot, and an update that changes the battle rules empties it.
- **Arcade stages** (the default flight plan): a descent into the moon, which is alive and asleep. A vertical
  shmup run through four authored stages, each with
  a boss at the end. The first three have an open-field brawl halfway; the last is
  short, and what waits there does not keep one shape. Score, lives, rank, weapon
  level and path carry from stage to stage. Pick any stage to start from: the ship
  starts with a gun and a rank that fit it. Stage runs keep their own best-run board.
- **The Mi-Go**: it comes near the end of the first stage and picks a dead ship apart.
  The pieces are its shots, and the wreck stops yours and its own: hide below it, then
  shoot from beside it. Later it flies with the last piece as a shield: shoot past it.
- **Father Dagon**: he comes up in the second stage, when its open-field brawl is
  won. He holds a carved pillar and throws ice: get off the marks on the floor. Then he
  lets go and swims, out at one edge and in at the other. The row that lights up is the
  row that he takes, and its bright end is where he comes in. The growth card waits
  until he is gone.
- **The Hound of Tindalos**: it comes in the third stage, when the last squadron is
  beaten. It comes only out of corners. Smoke rises in one first, and a line shows
  where it will go: leave the line, and shoot it while it is out. Then it is a pack
  of three, their lines cross where you were, and the smoke tells the order.
- **The Piper of Azathoth**: it plays in the aisle of the fourth stage. The floor
  round it is rings, and each beat sounds the dark one: step into the light before
  that. Its dancers move only when the note does. Then the flute breaks, and the
  beat is faster and wrong.
- **Belts of rock**: once in each of the first three stages rock lies across the way.
  Shoot through it, or fly to a gap: there is always one. In the second stage the gaps
  shut and open with the breath, and in the third a rock hides you from the eye, once.
- **Weapon cores**: a formation with a green light carries a core and leaves it when all
  of its ships are shot down. Each core raises the weapon one level, from 1 up to 5, and
  the hull and the shots grow with it. If the formation gets away, a later one brings the
  core. A death does not take the level. A core past level 5 fills the shield and the
  Break. The guns are plain data in `src/world/arsenal.ts`.
- **Passages**: from each stage the ship flies down into the next one, with no cut: past
  the dead Seraph and into the ice, down the drain of the trench, through the pupil of
  the eye. A passage takes four seconds (`src/render/passage.ts`), and any press skips it.
- **Paths**: on the way down to the third stage the hull takes one of two paths, for the
  rest of the run. A run that starts there or later asks for it in its first second. Each
  path has its own body and its own gun (`src/world/paths.ts`):

  | Class       | Paths                                                                                           |
  | ----------- | ----------------------------------------------------------------------------------------------- |
  | Scout       | **The Maw** bites at short range and mends its shield. **The Shoal** sends out young that hunt. |
  | Fighter     | **The Cage** opens into a wide fan. **The Storm** throws lightning from foe to foe.             |
  | Heavy       | **The Furnace** throws slow shells that burst. **The Reef** fires to every side, up close.      |
  | Interceptor | **The Needle** goes through all in its way. **The Sickles** swing out and close.                |

  The arena and the autobattle have no cores and no paths. In the arena a ship grows
  through upgrade cards alone.
- **Enemy bases**: two stand on the floor of each of the first three stages. A ward
  covers the core while any of its guns live. Break the guns, then the core, before the
  scroll carries it past: that clears every enemy shot, mends your shield and pays.
- **Bones**: they lie all through Approach. A bone stops every shot, yours too, and does no
  harm to a ship that touches it: hide behind it.
- **The breath**: the water of the Orbital Trench draws in to the middle, then pushes out to the
  walls. It takes your ship, every shot and every drop with it. The ice turns one second before.
- **The Door**: the window stops at it for three breaths. Keep out of its light on the breath
  in, and stand in the dark lane on the breath out.
- **Dead stars**: one drifts in Approach. A dead star draws in every ship and
  bends every shot, yours too. Its black core burns, but no shot crosses it: hide behind it.
- **Elder gates**: one stands in Approach, one in the Orbital Trench, and one before the last boss. Fly between the
  horns while the sign burns: it mends your shield and turns every enemy shot into an XP
  orb. Each gate works once, so choose the moment.
- **The eye**: it looks for you in Ganymede Core. A pale column falls where you are, narrows
  for a second, then burns. It does not follow you: get out of it. At the Blink the window
  stops, and the eye looks five times, faster each time.
- **Pulsars**: two turn in Ganymede Core. The two beams burn every ship they sweep, so
  lead enemies into them. Close to the star a beam is slow enough to stay ahead of.
- **Cantors**: one sings in each stage after the first. It never fires, but its red seal
  lights a point about once a second. Kill it before all seven burn, or a giant comes
  through in its place.
- **Sigils**: one base in each of the first three stages leaves a sigil. Take it to call a
  night-gaunt. For about 20 seconds it dives on small enemies and draws their fire.

## Controls

| Input                     | Action                                                       |
| ------------------------- | ------------------------------------------------------------ |
| Click a ship              | Take manual control (autobattle)                             |
| `W` `A` `S` `D` / arrows  | Steer the controlled ship                                    |
| `Space`                   | Fire                                                         |
| `2`–`7`                   | Abilities                                                    |
| `E` / `Tab`               | Change target (`Shift` goes back)                            |
| Right-click / Shift-click | Set a team rally point (autobattle)                          |
| Click empty space         | Release control, or drop a ship (autobattle)                 |
| `Z` / `X`                 | Launch reinforcements                                        |
| `H`                       | Toggle hull bars                                             |
| `M`                       | Mute / unmute audio                                          |
| `.`                       | Skip to the next soundtrack variation                        |
| `Esc`                     | Pause menu; back in menus                                    |
| `C`                       | Codex (pauses the game)                                      |
| `Shift` (hold)            | Focus: slow, tight fire (stages)                             |
| `R`                       | Break: cast the elder sign, which wipes enemy shots (stages) |
| `I`                       | Ship drifts / ship stops                                     |
| `F`                       | Full screen                                                  |

Change any key or pad button under **Change controls**, in the pause menu or the
settings corner of the title screen. Keys go by their place on the keyboard, so
`WASD` is the same hand shape on every layout. `Esc`, Start and the D-pad stay as
they are. The bindings are in `src/runtime/bindings.ts`.

A standard gamepad works everywhere, menus included, and vibrates in menus and on
hits; the settings can turn that off. The prompts on screen change to match the
last device you used.

On a phone the left stick steers, and the ship fires while your thumb is on it. Let
go to stop. Focus, Break and the abilities lie under the right thumb.

The settings have a colour-blind palette. One set serves all kinds of colour
blindness: it moves the four teams, the enemy's shots and the bars over a ship far
apart (`src/render/palette.ts`). The text size setting scales the whole UI, so sizes
in `src/ui` are in rem.

| Gamepad (Xbox / PlayStation)   | Action                                  |
| ------------------------------ | --------------------------------------- |
| Left stick / D-pad             | Steer; move in menus                    |
| Right stick                    | Aim the gun by hand; scroll in menus    |
| `RT` or `A` / `R2` or `✕`      | Fire; `A` / `✕` selects in menus        |
| `LB` hold / `L1` hold          | Focus: slow, tight fire (stages)        |
| `LB` `RB` / `L1` `R1`          | Change target (arena); change codex tab |
| `B` / `○`                      | Boost; back in menus                    |
| `X` / `□`                      | Missile                                 |
| `Y` / `△`                      | Break or nova special                   |
| `LT` / `L2` + a face button    | Mine, shield, cloak, force field        |
| View / Create                  | Ship drifts / ship stops                |
| Menu / Options                 | Pause; the main action in menus         |
| `RB` / `R1`, right stick click | Take, release a ship (autobattle)       |

## Ship classes

Four ships, each with its own stats, weapon and body. The hulls of a fleet change with
their rank (L1 stock → L3 veteran → L5 ace):

|                                                                                                       Ship (L1 → L3 → L5)                                                                                                        | Class           | Role                                                                   |
| :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------: | --------------- | ---------------------------------------------------------------------- |
|                   <img src="docs/hulls/scout.png" alt="Scout L1" width="40" /> <img src="docs/hulls/scout-l3.png" alt="Scout L3" width="44" /> <img src="docs/hulls/scout-l5.png" alt="Scout L5" width="48" />                   | **Scout**       | Fastest and most fragile; shares base-raid progress with nearby allies |
|             <img src="docs/hulls/fighter.png" alt="Fighter L1" width="40" /> <img src="docs/hulls/fighter-l3.png" alt="Fighter L3" width="44" /> <img src="docs/hulls/fighter-l5.png" alt="Fighter L5" width="48" />             | **Fighter**     | Balanced gunner; extra barrel at max level                             |
|                   <img src="docs/hulls/heavy.png" alt="Heavy L1" width="40" /> <img src="docs/hulls/heavy-l3.png" alt="Heavy L3" width="44" /> <img src="docs/hulls/heavy-l5.png" alt="Heavy L5" width="48" />                   | **Heavy**       | Armored; lays mines and refuels allies                                 |
| <img src="docs/hulls/interceptor.png" alt="Interceptor L1" width="40" /> <img src="docs/hulls/interceptor-l3.png" alt="Interceptor L3" width="44" /> <img src="docs/hulls/interceptor-l5.png" alt="Interceptor L5" width="48" /> | **Interceptor** | Nimble; fires seeking missiles                                         |

Classes counter one another in a four-way cycle:

<p align="center">
  <img src="docs/hulls/scout.png" alt="Scout" width="40" /> →
  <img src="docs/hulls/interceptor.png" alt="Interceptor" width="40" /> →
  <img src="docs/hulls/heavy.png" alt="Heavy" width="40" /> →
  <img src="docs/hulls/fighter.png" alt="Fighter" width="40" /> →
  <img src="docs/hulls/scout.png" alt="Scout" width="40" />
</p>

The ship you fly starts from the same body and grows further: with its rank, its cards
and its power-ups, and in the stages with its gun and its path. Its parts are in
`src/hull/pilot/`.

A ship deals more damage and closes distance against the class it counters. A
countered ship deals less damage and keeps its distance.

## Audio

Audio follows the deterministic sim. Combat events such as muzzle flashes,
explosions, and EMP blasts become sounds without a separate gameplay state.
All combat sounds are baked OGG clips. Shots, hits and kills give way to danger, to
CONTROL and to great events, and each one sounds from its place on the screen. The
short chimes are made in the browser. The menu, the arena,
each stage, the bosses, the last boss, a win and a loss have their own music, and
the tracks crossfade with the game state. The pause menu and the title screen
control master, music, SFX, and voice levels, plus mute; settings persist. Each kill of a
chain sounds one note higher than the last.

- **SFX** are procedural. Regenerate them with `bun run scripts/gen-audio.ts`
  (needs `ffmpeg`).
  Name some to bake only those: `bun run gen-audio cry-elder`. Each boss has one
  cry, played at a different speed as it arrives, changes and dies.
  A hit on the pilot sounds different on the shield and on the hull. A low hull
  and a full Break each have their own call. Each pilot ability has its own sound, and
  so have each gun of the stages, a new weapon level and a new path.
  `bun run loudness` measures each sound through the real mix, and plays nothing aloud.
- **Voice** is CONTROL on the radio, the pilot's memos, and the bosses in the
  pilot's head. Each hull has a pilot with a voice of its own. `src/ui/lines.ts`
  holds the lines, and the HUD shows each one. Some lines change with what the pilot
  did in this run, and some answer it (`src/runtime/marks.ts`). After a lost stage
  run the wreck of its pilot drifts through the next one, and says a memo to who flies
  close (`src/runtime/wreck.ts`). `bun run gen-voice`
  records them with yappr over ssh, each from one take in `scripts/voices`, and adds
  the radio, the recorder or the echo. The voice model, Breeze TTS 2, is for
  non-commercial use only.
- **Music** is in `src/assets/audio/music/*.ogg`, made with
  [Suno](https://suno.com) v6.1 on a Pro plan. Its terms allow commercial use of
  songs that were downloaded on that plan, and forbid hiding where they came from.
  `src/runtime/music.ts` says which track belongs to which moment.
  `bun run cut-music <song> <track>` trims a new one and sets its loudness;
  `scripts/gen-music.ts` is a dependency-free procedural fallback.

## Install

The live site installs as an app from the title screen, or on an iPhone or iPad
from the share menu. The whole game then runs offline, music included. A new
version downloads only the files that changed, beside the version in play. The
next launch takes it. If it can not open your saved run, it waits on the title
screen until you accept it. The service worker is in `src/pwa/`, and only a
production build has it.

On a Mac, a controller works in the installed app only from Chromium 153. The
title screen says so on an older one; a browser tab and the desktop app are not
affected.

## Desktop app

`desktop/` wraps the production build in Electron, which has WebGPU on Windows,
macOS and Linux. It opens in full screen, and remembers if you turn that off.

```bash
bun run desktop          # build the game and open it in the app
bun run desktop:pack     # stand-alone app for this computer → dist/desktop/
bun run desktop:pack --platform=win32 --arch=x64    # … or for another one
```

The app also keeps the progress (scores, feats, the saved run) in one file,
`saves/progress.json` in its own folder, so that it can move to another computer.
Graphics, sound and keys stay with each computer.

The packed app is not signed, so macOS and Windows warn before the first start.
[What is left for a Steam release](docs/steam-release.md).

## Develop

Requires [Bun](https://bun.com) (≥ 1.3).

```bash
bun install
bun run dev        # dev server with HMR at http://localhost:3000
bun test           # sim characterization tests
bun run check      # lint, types, shaders and tests
bun run shots      # draw every asset and boss fight, compare with test/shots/ (--update accepts)
bun run look 1:boss elder    # photograph a stage moment, an exhibit or the title on the real GPU → dist/look/
bun run look maw-5/3:boss    # the same with a hull or path, and the level of its gun
bun run look 4:boss --vs=main # each picture beside the same one at another commit
bun run startup    # time the built game from a cold start on a slow phone, and count the frames of its opening → dist/startup/
bun run updates    # ship three versions of the built game to one player: what is downloaded, what plays, is the run safe
bun run design chaos         # a hull before and now, what the numbers say, which parts nobody sees → dist/design/
bun run hull:sheet --pilot   # draw what each hull of the pilot grows, on both paths → /tmp/hull-sheet.png
bun run replay f   # fly a run again, from the file that Pause → "Save this run" gives a player
bun run pad D D A  # walk the menus with a pretend controller, and print what has focus
bun run cost main~3  # ms for one frame now against an older commit, on this machine's GPU
bun run sweep      # bots fly every stage, hull, path and difficulty: count the clears, and what killed them
bun run loudness   # how loud each sound is, measured without a speaker
bun run hero       # recapture docs/hero.png from a live Autobattle (needs the dev server)
bun run hulls      # re-render docs/hulls/*.png from the 3D hull meshes (headless WebGPU)
```

`look`, `pad`, `cost` and `hero` drive the browser through
[belt-webdriver](https://github.com/alanrsoares/belt) 0.21 or later. No tool here
opens a window. They go to the title without the opening:
`bun run look title --set=ganymede.opening:on --wait=0,1500,900` photographs it.

See [`docs/design-loop.md`](docs/design-loop.md) for the hull, stage/balance, voice/audio, and concept-art design loops.

## Build & deploy

```bash
bun run build      # bundle (HTML + Tailwind + assets) → dist/
bun run deploy     # build, then force-push dist/ to the gh-pages branch
```

Pushing to `main` also auto-builds and deploys via
[`deploy.yml`](.github/workflows/deploy.yml) (GitHub Pages). `bun run deploy` is
the manual fallback.

## Architecture

The simulation is a pure, seeded, Elm-style state machine. `update(msg, world)`
returns a new immutable `World`; it never calls `Date.now()` or `Math.random()`,
so runs are fully deterministic and testable.

| Path                  | Responsibility                                                                                                   |
| --------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `src/world/`          | The sim: `update`, per-system tick phases (`tick/*`), steering, tuning, factory                                  |
| `src/story/`          | Chapter 0, before stage 1, and the relay of the story mode. Not in the sim, so neither breaks a saved run        |
| `src/hull/`           | Procedural 3D hull catalog, flat-shaded mesh baker, and spine articulation                                       |
| `src/drydock/`        | 3D hull editor: run `bun run dev`, then open `/drydock`                                                          |
| `src/gallery/`        | Viewer for every asset: run `bun run dev`, then open `/gallery`. ⌘K or Ctrl+K finds anything, `?` lists the keys |
| `src/workbench/`      | What the drydock and the gallery share: commands and keys, palette, camera, pointer, theme                       |
| `src/render/overlay/` | Pure view that turns a `World` into GPU instance buffers                                                         |
| `src/render/gpu.ts`   | WebGPU renderer (raw WebGPU + `vgpu` bloom pass + `typegpu/data` layouts)                                        |
| `src/runtime/`        | Imperative edges: DOM input and the fixed-timestep loop                                                          |

`/gallery#lore` is a map of the lore: who and what there is, and the lines that tell it.
The gallery is also [on the site](https://alanrsoares.github.io/ganymede/gallery). It tells the
whole story, and there it cannot write to the source.

The gallery's four stages have a timeline: drag along it to go to a point, drag a
mark to move a formation, a base or a structure, then write the result into
`src/world/stages.ts`. Run `bun test` after that: the tests say if a base stands
too near a flip.

UI chrome is React and Tailwind v4. The shared components are in `packages/ui`:
shadcn/ui conventions on Base UI, written with styled-cva.
