---

name: hull-critique
description: Review checklist for Ganymede procedural ship hulls — silhouette, palette, shading, and in-game readability. Use when critiquing a hull recipe, reviewing drydock exports, or deciding whether a redesign actually improved the ship.
---

# Hull Critique

Structured review for hull recipes (`src/hull/catalog.ts`, `src/hull/pilot/` / drydock exports).
Judge at both scales the game renders: the tiny top-down sprite-scale swarm
and the close-up (drydock inspector, ship cards). A hull that only works
zoomed-in is a failed hull.

## How to review

Run the headless feedback loop first:

- `bun run design <hull>` — each form before and now, in grey, as a small sprite, with its
  change of outline and a map of its parts, and its measures next to those of its peers.
  It covers ships and horrors. `--at=x,y` names the part at a pixel.
- `bun run hull:audit` — automated checks of the fleet (not of the horrors) for eye rules, asymmetry, boxiness, banking thickness, Y-bounds, and engine anchor sync.
- `bun run hull:sheet [class]` — renders all 5 critique angles (top-down, 3/4, 72° bank, mono tint, tiny-scale strip) into `/tmp/hull-sheet.png` for visual inspection.

Or load the recipe in drydock (`/drydock`), or read `src/hull/catalog.ts` directly. Score each section, worst finding first. Every finding names the offending part index and a concrete fix.

## 0. Cold read

The author of a hull sees what they meant. So a reader who knows nothing goes first.

1. `bun run design <hull>` writes each form alone to `dist/design/cold/`, as `a.png`,
   `b.png` and so on, in a random order. The key is in `dist/design/cold-key.json`.
2. Start one fresh agent. Give it the paths of the pictures and these questions, and
   nothing else: no name, no game, no source, no word about which is new, and no key.
   - What is it? Say what you see in ten words, before you look for detail.
   - Where does your eye go first, and where second?
   - Which shapes can you not name? Which look broken, or stuck on?
3. Open the key and compare the answers with the brief. If the reader does not name the
   thing, or looks at another place first, the hull is not done. Do not explain it to the
   reader: change the hull, and ask a new one.

Use the reader to learn what a picture says, not which one is best. On 2026-12-26 a reader
named the true faults of all three bodies of Nyarlathotep, and put last the one that the
user likes most. Taste is the user's.

## 1. Silhouette (tiny scale — the one that matters)

- [ ] Class read: does the aspect ratio alone say scout-dart / fighter-cross /
      heavy-slab / interceptor-needle? Squint test: shrink to ~10 px.
- [ ] Distinct from the other three classes at 10 px — overlap means one of
      them loses.
- [ ] Nose obvious: can you tell heading at a glance? (Nose is +Y; taper or
      maw should point it.)
- [ ] No silhouette mush: greebles that protrude past the main mass blur the
      outline. Tuck them or fatten the mass.

## 2. Boxiness

The historical failure mode. A hull reads "boxy" when:

- [ ] Slab-dominant with `tx`/`tz` near 1 (untapered = literal box). Want
      taper, angled `rot`, or overlapping offset masses breaking the prism.
- [ ] All edges parallel to axes — no part rotated off-grid.
- [ ] Uniform part sizes — no big-medium-small rhythm.

## 3. Palette + emissives

- [ ] Exactly one `eye` (emissive cold blue), centred at `x = 0`.
- [ ] `acid` only where light sources make sense (nozzles, sacs); every
      nozzle part has a matching `ENGINES` anchor (mirrored pairs = two
      anchors).
- [ ] Material logic: `bone`/`carapace` masses, `sinew` joins, `fang` points,
      `maw` negative space. A fang-colored hull mass reads as noise.
- [ ] Check `mono` toggle: shape must survive without palette.

## 4. Art direction

- [ ] Cosmic-horror read: does it look grown/ossified, not manufactured?
      Nicknames are the bar — Lamprey, Ossuary, Leviathan, Stinger.
- [ ] Clean bilateral symmetry: every off-centre part uses `mirror: true` and
      centreline parts sit at `x = 0`.

## 5. Technical

- [ ] All prims convex (centre-outward normal contract — see `hull-design`).
- [ ] Parts within ~±1.1 Y so `radius` ≈ half-length holds; oversized hulls
      lie about their hitbox (`shipRadius` in the sim is untouched by visuals).
- [ ] Part count sane: enough for close-up interest (~10–20 with greebles),
      not so many the instanced bake bloats for detail nobody sees.
- [ ] Banking check: toggle `bank` in drydock — thin flat hulls vanish
      edge-on at full roll.

## Verdict format

```
verdict: ship / rework / reject
silhouette: <pass/fail + one line>
worst finding: <part index, problem, fix>
findings: <ordered list, each with part index + concrete fix>
```

Critique backlog lives with drydock — findings that aren't fixed now are real
work items, not throwaway notes; record them in the PR or an issue.
