# Design loops

How changes are judged in Ganymede. Each discipline has a tight measure-edit-verify loop built around the repo's own scripts.

## 1. Hulls & 3D visual design

Full authoring grammar and review checklist live in [`.agents/skills/hull-design/SKILL.md`](../.agents/skills/hull-design/SKILL.md) and [`.agents/skills/hull-critique/SKILL.md`](../.agents/skills/hull-critique/SKILL.md).

1. **Block in & inspect**: edit recipes in `src/hull/`, then run `bun run design <hull>` to render before/now views, silhouettes, and unseen parts into `dist/design/`.
2. **Point at parts**: `bun run design <hull> --at=x,y` identifies the part index at a pixel.
3. **Live tune**: `bun run dev` → `/drydock` for real-time geometry, palette, emissive, and articulation tweaks; export back into `src/hull/`.
4. **Check in play**: `bun run look 4:boss --vs=main` and `--size=390x844` to judge readability at gameplay scale on desktop and phone.
5. **Lock regressions**: `bun run shots` compares all gallery/boss/stage exhibits against `test/shots/` (`bun run shots --update` to accept intentional changes).

## 2. Stages, choreography & balance

Stage scripts live in `src/world/stages.ts` (design notes in [`docs/stages.md`](stages.md) and [`docs/black-court.md`](black-court.md)).

1. **Scrub the stage**: `bun run dev` → `/gallery` gives a timeline over all four stages; drag formations/items directly on the canvas to adjust positions.
2. **Photograph set pieces**: `bun run look 1:boss 2:1700 4:landed+245` captures exact moments on the real GPU (desktop and `--size=390x844`).
3. **Measure difficulty**: `bun run sweep` (or `bun run sweep --stage=4`) flies bots across stages, hulls, paths, and difficulties to report clear rates and death clusters.
4. **Verify invariants**: `bun run check` enforces stage ordering, opening fairness, breath/Door lanes, belt paths, and boss chains.
5. **Update visual baselines**: if stage layouts or set-piece positions shift, run `bun run shots --update` (on macOS without Playwright's bundled Chromium, pass `CHROME=...`).

## 3. Story, voice & audio

Spoken lines live in `src/ui/lines.ts`; voice profiles and radio/recorder/mind filter chains live in `scripts/lib/speakers.ts`.

1. **Edit lines**: update `LINES` in `src/ui/lines.ts`. Keep combat lines short (≤10 words); longer pilot monologues belong in calm `cruise` or `quiet` stretches (`isCalm` in `src/world/scroll.ts`).
2. **Generate voice clips**: `bun run gen-voice` synthesizes missing clips via `yappr` (`YAPPR_HOST`, default `ai.local`), applies each speaker's ffmpeg chain, and verifies intelligibility with Whisper. Pass line or clip IDs (`bun run gen-voice approach-seraph-1 ...`) to re-roll specific takes.
   After a line gets new words, or a clip is moved or cut by hand, run `bun run gen-voice --check`: it listens to all clips and lists the unclear ones, worst first. `--fix` records those again, and keeps a take only if it is clearer. Neither hears tone or loudness.
   Before a line gets new words, run `bun run plot story` or `bun run plot heavy bones`: it prints the whole script of one route, with the earlier words that each line leans on. The links are in `src/story/plot.ts`. A new line that recalls an older one gets a link there. `test/plot.test.ts` walks every route, and fails if a line leans on words that were changed or never said. It does not judge the meaning: a person or an agent still has to read the script.

   `⌘K` in the gallery opens any asset, stage or lore card by name, and `?` lists its keys.
   `/gallery#lore` shows the lore as a graph: who and what there is, and how they stand to each other. Pick a card to see the words of the game that tell each relation, and play their clips. The mode and the slider show what a player knows after each chapter. The graph is in `src/story/lore.ts`. `test/lore.test.ts` fails if the game does not say the words of a relation any more. `bun run look lore/control/stage/3` takes a picture of it.
3. **SFX & music**: `bun run gen-audio` builds procedural SFX; `bun run gen-music` / `bun run cut-music` handle soundtrack stems.
4. **Check mix & timing**: `bun run loudness` measures in-game loudness; `bun test test/lines.test.ts` checks clip existence, duration vs. display window, and zero overlap.

## 4. Concept art & store assets

- **Reference captures**: [`docs/concept-art/prompts.md`](concept-art/prompts.md) lists `bun run look` commands for capturing in-game compositions.
- **Marketing & icons**: `bun run hero`, `bun run hulls`, and `bun run icons` render key art, hull sheets, and app icons from the live renderer.
