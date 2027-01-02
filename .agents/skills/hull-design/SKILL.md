---

name: hull-design
description: Authoring grammar for Ganymede's procedural 3D ship hulls (part recipes in src/hull/, palette semantics, drydock workflow). Use when creating or editing hull recipes, adding primitive kinds, tuning engine anchors, or making ships read better on screen.
---

# Hull Design

How to author and edit the procedural ship hulls. The part grammar in
`src/hull/catalog.ts` is the asset pipeline — hulls are plain serializable data,
not imported meshes. Never replace this with static glTF/OBJ assets: that kills
the drydock designer, per-part palette recolor, emissive baking, and the
kilobyte-scale footprint.

## The loop

Follow it for every new body and every redesign. One turn takes seconds, so take many.

1. **Brief.** Write three lines before any part: what the thing is, with the source that
   says so; the one place where the look must rest; the outline in five words.
2. **Block it in** with the large masses only, and run `bun run design <hull>`. It draws
   each form at `main` and now, in grey, as a small sprite, as a change of outline, and as
   a map of its parts. `--vs=<commit>` picks another "before".
3. **Read the numbers against the peers.** They are the same measures of the other hulls
   of its kind. A number outside their range is a question, not a fault. "Looks first at"
   must name the part from the brief. A "focus" near 1 means that the look has nowhere to
   rest. "Never seen" lists parts to delete or to move.
4. **Point, do not guess.** `bun run design <hull> --at=x,y` names the part at a pixel of
   the sheet.
5. **Add detail** only when the grey picture and the small sprite are right.
6. **Look at it in play:** `bun run look 4:boss --vs=main`, then with `--size=390x844`.
   There `chaos/0`, `chaos/0.5` and `chaos/1` are moments of its fight, not levels.
7. **Ask for a cold read** (`hull-critique`). You know what you meant, so you cannot judge
   what it says.
8. Pass the gates under Workflow, then `bun run cost main <exhibit>` for a large body.

## File map

| File                      | Role                                                                                    |
| ------------------------- | --------------------------------------------------------------------------------------- |
| `src/hull/catalog.ts`     | `PartDef` grammar, `PALETTE`, the fleet's hull `RECIPES`, `ENGINES` anchors             |
| `src/hull/bake.ts`        | Prim builders, `assembleShipMesh`, `pickPart`                                           |
| `src/hull/pilot/`         | What the pilot's hull grows, one file per class (see the end)                           |
| `src/shaders/ship.wgsl`   | Instanced hull shading: key light + spec + rim, team tint, emissive bloom               |
| `src/render/mesh-pass.ts` | Generic instanced mesh pass                                                             |
| `src/drydock/`            | Hull designer tool — served at `/drydock` (run `bun run dev`)                           |
| `src/drydock/store.ts`    | Designer state: working copies in localStorage, export/import JSON clipboard round-trip |

## Coordinate conventions

- Ship local space: **nose along +Y**, +Z toward viewer. Author within roughly
  ±1.1 along Y so instance `radius` ≈ half-length in pixels.
- Rotations are Euler radians applied **Rz·Ry·Rx**. Use the `deg()` helper.
- In-game the camera is top-down with a fixed tilt; heading rotates in the
  screen plane, roll banks about +Y.
- In a stage the ships lie on a floor that runs away from the viewer
  (`FLOOR_DEG` in `src/render/overlay/ships.ts`), so the tail is nearer than the
  nose. The drydock and `hull:sheet` still draw the old lean: judge a hull in play
  with `bun run look 1:600`.

## Part grammar

A hull is `PartDef[]`. Each part:

```ts
{ prim: PrimDef, scale: V3, rot?: V3, pos: V3, color: PaletteKey, mirror?: boolean }
```

`mirror: true` also bakes an x-negated copy (position and rotation mirrored).

Prims (`PrimDef`):

- `{ kind: "slab", tx, tz }` — tapered box along Y: base quad at y=−0.5,
  nose quad at y=+0.5 scaled by (tx, tz). `tx=tz=1` is a box; near-zero tapers
  to a spike. The workhorse: hull masses, plates, fins, fangs.
- `{ kind: "hex", taper }` — tapered hex prism along Y: barrels,
  pods, eye stalks.
- `{ kind: "orb" }` — subdivided octahedron sphere (r=0.5): eyes, sacs, domes.
- `{ kind: "tube", length, width, curl, lift, from, to }` — a horn that grows
  from the part origin along +Y, tapers and curls (radians, clockwise). The
  designer calls it "horn". It has its own length and width, so keep the scale
  at `[1, 1, z]`; a `z` under 0.5 flattens it into a wing blade. `tip` on the
  part fades it to a second colour. Prefer it to a slab for wings, claws and
  tusks. In `catalog.ts`, write one with the `horn()` helper.
  `barbs` cuts that many hooked teeth into the inside of the curl.
- `{ kind: "wing", span, fingers, spread, torn, skin }` — a bat wing rooted at
  `pos`: the leading edge runs along +Y and the skin trails toward +X. Bake it
  twice in one place, `skin: true` for the membrane and `skin: false` for the
  bones. Root it at a negative x with a heading past 180° to make the arm rise
  behind the body and the fingers fan outward, as the Dreamer's do.

- `{ kind: "plumage", span, quills, long, torn }`: one layer of the feathers of a
  bird's wing (`src/hull/plumage.ts`). The arm runs along +Y and the feathers trail
  toward +X. `angelWing()` in `horrors.ts` puts three layers in one place, the short
  ones on top. Each feather fades from `color` at its root to `tip` at its end, and
  that is what shows the layers.
- `{ kind: "drape", length, line, open, deep, folds, fold, sag, torn, from, to }`
  — hanging cloth: a hood, cape, sleeve, robe or skirt. It hangs from `pos` along
  +Y. `line` gives the half widths from top to hem, `open` how far it stands open
  toward the viewer, `sag` lets the -X side hang down as a sleeve does. With
  `folds: 0` it is a smooth turned shape, such as a crown. In `horrors.ts`, use
  `drape()`; its `border` bakes the last stretch again in its own colour. Never
  build cloth from slabs: they read as planks.

### The convexity contract

Every prim except `tube`, `wing`, `plumage` and `drape`, which carry their own normals, MUST be convex. Normals are not authored: `assembleShipMesh` gives
each face a flat normal flipped to point **away from the part's centre**
(`outwardNormal`). A concave prim gets wrong-facing normals and shades inside
out. If you add a new prim kind, keep it convex (or convex enough that
centre-outward normals hold), and:

1. Extend the `PrimDef` union in `src/hull/catalog.ts` and the `buildPrim` switch in
   `src/hull/bake.ts`.
2. Add a default in `PRIM_DEFAULTS` (`src/drydock/ops.ts`) and parameter
   fields in `src/drydock/ui/PartPanel.tsx` so the designer can edit it.
3. Old localStorage hulls (`drydock-hulls-v1`) won't have the new kind — fine;
   loader falls back per-class only when data is missing, not per-prim.

## Hides

Each class wears its own skin, drawn in `src/shaders/ship.wgsl`: scout wet eel
skin, fighter dry bone with war paint, heavy barnacled shell with a furnace in
the seams, interceptor beetle glass. `CLASS_SLOT` in `src/hull/catalog.ts` picks
the skin through the `HIDE` pipeline constant, so a mesh drawn for a class must
go through `inHide` (`src/hull/bake.ts`). Fine detail fades out at arena size.
Check a change with `bun run hull:sheet`, whose last column is 16 to 40 px.

## Palette semantics

`PALETTE` keys are meaning, not just color. Team tint multiplies on top in
`ship.wgsl` (near-white multiply, k=0.55), so parts keep their material read
while soaking team hue. Components **> 1.0 mark emissive** — the shader lets
them bloom.

| Key        | Material                  | Use                              |
| ---------- | ------------------------- | -------------------------------- |
| `bone`     | pale structural           | primary masses, spines           |
| `carapace` | void purple               | shells, wings, plates            |
| `sinew`    | dark connective           | stalks, engine polyps, joins     |
| `fang`     | pale ivory                | spikes, barbs, teeth             |
| `acid`     | **emissive** portal green | engine nozzles, mine sacs        |
| `eye`      | **emissive** cold blue    | the cyclopean eye — one per hull |
| `maw`      | near-black                | mouths, intakes, negative space  |

## Art direction

Cosmic-horror-meets-acid-cartoon: bone carapace masses, fang spikes, glowing
polyps, one cyclopean eye per hull. Current hulls: scout "Lamprey", fighter
"Ossuary", heavy "Leviathan" (doubles as carrier bulk), interceptor "Stinger".

Rules that keep hulls readable:

- **Silhouette first.** In-game ships are tiny (`SHIP_LEVEL_SIZES` 4.5–9.2 px
  radius). Aspect ratio carries the tiny-scale read: dart / cross / slab /
  needle per class. Verify silhouette at gameplay scale in the drydock swarm
  view before polishing.
- **Greebles second.** Detail (barbs, pods, vents) sells role up close in the
  inspector and ship cards; it must not muddy the silhouette.
- **Bilateral symmetry.** Keep hulls cleanly symmetric about X: centreline
  parts sit at `x = 0`, off-centre parts use `mirror: true`.
- **One eye.** Every hull gets exactly one centred emissive `eye` orb (`x = 0`).
  It watches.

## Engine anchors

`ENGINES[cls]` lists nozzle exits (`{ pos, w }`) for the plume pass. Mirrored
nozzle parts need **both** anchors listed explicitly (the plume pass has no
mirror logic). When you move or add an `acid` nozzle part, update its anchor to
match — desync reads as flames from bare hull.

## Workflow

1. `bun run dev` → open `/drydock`. Edits live in localStorage working
   copies, debounce-rebaked (80 ms) into the live mesh.
2. Inspector (left): drag to orbit, click a part to select. Designer panel
   edits prim params, scale/rot/pos, palette, mirror. One-deep undo
   (undo twice = redo). Swarm (right) shows true gameplay scale + two rocks.
3. **Export** copies `{ parts, engines }` JSON to clipboard — valid TS literal.
   Paste over the recipe in `src/hull/catalog.ts` to make it stock. Import does
   the reverse.
4. Toggle `mono` to check shape without palette; toggle `bank` to check roll.
5. For a fast headless feedback loop without opening a browser:
   - `bun run hull:audit` — checks eye count/offset, asymmetry, boxiness, banking thickness, hitbox Y-bounds, and engine anchor sync.
   - `bun run hull:sheet [class]` — renders a 5-column contact sheet (top-down 28°, 3/4 hero, 72° bank, mono tint, and 16/24/36px squint strip) to `/tmp/hull-sheet.png` (or `OUT=...`).
   - `bun run hulls` — updates the README icons in `docs/hulls/*.png`.

Gates before shipping recipe changes: `bunx tsc --noEmit`, `bunx biome check`,
`bun test`. Recipes are data — no sim determinism impact — but keep them
formatted (biome will reflow pasted JSON).

For evaluating a hull's quality, use the `hull-critique` skill.

## Horrors: the look to hold

Stage creatures live in `src/hull/horrors.ts` and shade through `horrorSkin` in
`ship.wgsl`. They are drawn as ink on lamplit paper:

- Bodies stay near black. The palette colour is squared and drowned, so pick a
  key for its order (`fang` palest, then `bone`, `flesh`, `carapace`, `sinew`),
  not for its hue.
- Form comes from a violet sheen, amber light behind the edge, and hatching that
  fades out below about 80 px.
- Eyes are small cold points (`gleam`), many rather than large.
- Something lit must sit behind a creature or it is lost on a dark stage: a boss
  has its rune page (`SHAPE.sigil`), the small ones have a haze.
- A boss heaves on its own slow clock (`bossClench`). Never tie a large body's
  limbs to its reload: some forms fire twice a second and it reads as a spasm.
- A boss wears three bodies, at levels 1, 3 and 5. Give each its own outline:
  `minLevel` is the form that grows a part, `maxLevel` the last that keeps it.
  The baker works out what sprouts and what is cast off (`formParts`), and the
  shader plays the change (`vsRigged`). Check it with
  `bun run hull:sheet bosses --levels --moult`. A sheet shows a boss upside down:
  in play its +Y side hangs toward the pilot.

- `veil` on a limb's rig is the angle that it turns to cover the face. The Seraph
  comes in like that and opens (`veilOf` in `horror-pose.ts`). Check it with
  `bun run hull:sheet seraph --veil`, then `bun run look 1:comes --wait=900,300,300`.
- Set `supple` on a limb in `horrors.ts` to make it a tentacle: smooth, with
  suckers, rings enough to coil, and a rolled tip. Leave it off for claws, horns
  and legs. `src/render/overlay/limbs.ts` bends every limb as a chain of joints
  that the water drags, so judge one in motion (`bun run look`), not at rest.
- An arm or a leg has bones, so never build one from `limb` or from bare prims. Use
  `src/hull/anatomy.ts`: `bones` for the two bones, `hand` or `talons` for the end,
  and `hangOn` for what a bone carries. `Moves` says how the wrist travels, if it
  `holds` something, and how the fingers bend. `src/render/overlay/arms.ts` puts the
  elbow where the bones let it. `limb` stays for tentacles, horns and wings.

## The pilot's hull: gear

The ship the player flies starts from the fleet's recipe and grows. `src/hull/gear.ts`
names the channels that grow it, and `src/world/gear.ts` says what feeds each one: the
weapon level, the two paths, the rank, the upgrade cards, the power-ups, the shield, a
muster and drones. The parts are in `src/hull/pilot/<class>.ts`, made with the helpers in
`kit.ts`:

- `on(channel, from, to, parts)` grows parts as the channel climbs from `from` to `to`.
- `weapon(level, parts, until)` grows parts at one weapon level. With `until` they are
  gone again at a later level. Do not use `minLevel` or `maxLevel` for that.
- `worn(["stock", "a", "b"], parts)` says which forms wear the parts: before the choice,
  on the first path, on the second. Without it, every form does.
- `recipe(cls, keep)` is the fleet's body. `keep` names the parts of it that only some
  forms still wear. Both paths must keep the nozzles, because `ENGINES` lights each one.

Rules:

- One mesh per class carries every part, and only the parts that show are drawn
  (`shownSpans`). A new channel goes into `GEAR_CHANNELS` and into `held` in `vsPilot`
  (`ship.wgsl`), in the same order, and `wanted` in `src/world/gear.ts` feeds it.
- In play the ship is about 40 pixels wide, so each step must change the outline.
- What the body shows never changes the hitbox.
- The stance of each power-up is in `vsPilot`. `gearStretch` mirrors its stretch for the
  plumes.
- Check it with `bun run hull:sheet --pilot [class]`, then in a fight:
  `bun run look maw-5/3:boss`.
