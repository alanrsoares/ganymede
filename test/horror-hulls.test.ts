// Horror hulls: plain data, sane bounds, and a body that names its attack.
import { expect, test } from "bun:test";
import { makeHullMesh } from "~/hull/bake";
import { PALETTE, TIER_LEVELS } from "~/hull/catalog";
import {
  GREAT_HORRORS,
  HORROR_IDS,
  HORRORS,
  LESSER_LORDS,
} from "~/hull/horrors";
import { hullParts, tiersOf } from "~/hull/ids";
import { type Mesh, meshStride } from "~/render/mesh";
import { STAGES, skinFor } from "~/world";

const BOSSES = [...GREAT_HORRORS, ...LESSER_LORDS];

const reachOf = (mesh: Mesh): number => {
  let reach = 0;
  for (let i = 0; i < mesh.data.length; i += meshStride(mesh))
    reach = Math.max(reach, Math.hypot(mesh.data[i], mesh.data[i + 1]));
  return reach;
};

test("horror recipes are serializable, coloured from the palette and in bounds", () => {
  expect(JSON.parse(JSON.stringify(HORRORS))).toEqual(HORRORS);
  for (const id of HORROR_IDS) {
    for (const p of HORRORS[id]) expect(PALETTE[p.color]).toBeDefined();
    for (const tier of tiersOf(id)) {
      const mesh = makeHullMesh(id, TIER_LEVELS[tier]);
      const reach = reachOf(mesh);
      expect(reach).toBeGreaterThan(0.8);
      // Nobody aims at an arm's tip: limbs spread past the body that is hit.
      expect(reach).toBeLessThan(BOSSES.includes(id) ? 2.7 : 2.1);
    }
  }
});

test("each boss wears its own body and brings something new in every form", () => {
  const skins = STAGES.map((s) => s.boss?.skin);
  expect(new Set(skins).size).toBe(STAGES.length);
  for (const id of BOSSES) {
    // Growth or a change of mask: either way a form is not the last one again.
    const forms = tiersOf(id).map((t) =>
      hullParts(id, TIER_LEVELS[t]).map((p) => JSON.stringify(p)),
    );
    for (let i = 1; i < forms.length; i++)
      expect(forms[i].some((p) => !forms[i - 1].includes(p))).toBe(true);
  }
});

test("the body follows the emitter, whatever class flies it", () => {
  expect(skinFor("heavy", "ring")).toBe(skinFor("scout", "ring"));
  expect(skinFor("scout")).toBe("mite");
  expect(skinFor("fighter", "aimed")).toBe("leech");
});

test("a small horror shows the mouths that its attack and the codex promise", () => {
  const mouths = (id: "fanshell" | "bloom" | "gullet") =>
    HORRORS[id].filter((p) => p.rig?.kind === "throat").length;
  expect(mouths("fanshell")).toBe(5);
  expect(mouths("bloom")).toBe(1);
  expect(mouths("gullet")).toBe(1);
  expect(HORRORS.bloom.some((p) => p.rig?.kind === "eye")).toBe(false);
});
