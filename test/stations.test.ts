import { expect, test } from "bun:test";
import { assembleShipMesh } from "~/hull/bake";
import { BASE_PARTS, BASE_PLATES, PAD_PARTS } from "~/hull/stations";
import { padForm, phaseLeft } from "~/render/overlay/field";
import baseWGSL from "~/shaders/base.wgsl" with { type: "text" };
import { CENTER_PAD_PHASE_GENS, CENTER_PAD_PHASES } from "~/world/tuning";

test("every share of a base's health has its own plate", () => {
  // base.wgsl reads a phase of 1 or more, with no swing, as "breaks n-th".
  const breaks = BASE_PARTS.flatMap(({ rig, color }) =>
    rig && !rig.swing && color === "bone" ? [rig.phase] : [],
  );
  expect(breaks.sort()).toEqual(
    Array.from({ length: BASE_PLATES }, (_, i) => i + 1),
  );
  expect(baseWGSL).toContain(`const PLATES = ${BASE_PLATES}.0;`);
});

test("only the armor breaks off a base, never its eye or the pad's heart", () => {
  for (const parts of [BASE_PARTS, PAD_PARTS]) {
    const { data, vertexCount } = assembleShipMesh(parts);
    const floats = data.length / vertexCount;
    const breaking = Array.from({ length: vertexCount }, (_, i) =>
      data.slice(i * floats, (i + 1) * floats),
    ).filter((v) => v[13] >= 1 && v[14] === 0);
    // The armor turns about a ring; the eye and the heart, about the middle.
    for (const v of breaking)
      expect(Math.hypot(v[9], v[10])).toBeGreaterThan(0.3);
  }
});

test("the center pad's clock runs down once per phase", () => {
  expect(phaseLeft(0)).toBe(1);
  expect(phaseLeft(CENTER_PAD_PHASE_GENS / 2)).toBe(0.5);
  expect(phaseLeft(CENTER_PAD_PHASE_GENS)).toBe(1);
});

test("the center pad takes its next form exactly when it gives the next thing", () => {
  const phases = CENTER_PAD_PHASES.length;
  for (let i = 0; i < phases; i++) {
    const start = i * CENTER_PAD_PHASE_GENS;
    expect(padForm(start)).toBe(phases + i);
    expect(padForm(start + CENTER_PAD_PHASE_GENS / 2)).toBe(phases + i);
    expect(padForm(start + CENTER_PAD_PHASE_GENS - 1) % 1).toBeGreaterThan(0.9);
  }
});
