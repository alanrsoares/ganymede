// Horror hulls: plain data, sane bounds, and a body that names its attack.
import { expect, test } from "bun:test";
import { makeHullMesh } from "~/hull/bake";
import { HULL_TIERS, PALETTE, TIER_LEVELS } from "~/hull/catalog";
import { GREAT_HORRORS, HORROR_IDS, HORRORS } from "~/hull/horrors";
import { hullParts, tiersOf } from "~/hull/ids";
import { meshStride } from "~/render/mesh";
import { STAGES, skinFor } from "~/world";

test("horror recipes are serializable, coloured from the palette and in bounds", () => {
  expect(JSON.parse(JSON.stringify(HORRORS))).toEqual(HORRORS);
  for (const id of HORROR_IDS) {
    for (const p of HORRORS[id]) expect(PALETTE[p.color]).toBeDefined();
    for (const tier of tiersOf(id)) {
      const mesh = makeHullMesh(id, TIER_LEVELS[tier]);
      const { data } = mesh;
      let reach = 0;
      for (let i = 0; i < data.length; i += meshStride(mesh))
        reach = Math.max(reach, Math.hypot(data[i], data[i + 1]));
      expect(reach).toBeGreaterThan(0.8);
      expect(reach).toBeLessThan(1.7);
    }
  }
});

test("each boss wears its own body and grows parts in every form", () => {
  const skins = STAGES.map((s) => s.boss?.skin);
  expect(new Set(skins).size).toBe(STAGES.length);
  for (const id of GREAT_HORRORS) {
    const [a, b, c] = HULL_TIERS.map(
      (t) => hullParts(id, TIER_LEVELS[t]).length,
    );
    expect(b).toBeGreaterThan(a);
    expect(c).toBeGreaterThan(b);
  }
});

test("the body follows the emitter, whatever class flies it", () => {
  expect(skinFor("heavy", "ring")).toBe(skinFor("scout", "ring"));
  expect(skinFor("scout")).toBe("mite");
  expect(skinFor("fighter", "aimed")).toBe("leech");
});
