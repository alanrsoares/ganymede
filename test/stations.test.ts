import { expect, test } from "bun:test";
import { assembleShipMesh } from "~/hull/bake";
import type { PartDef } from "~/hull/catalog";
import { FORTS, type FortBody } from "~/hull/forts";
import { BASE_PLATES } from "~/hull/ring";
import { STATIONS } from "~/hull/stations";
import { padForm, phaseLeft } from "~/render/overlay/field";
import { baseWGSL } from "~/shaders";
import { STAGES } from "~/world";
import { CENTER_PAD_PHASE_GENS, CENTER_PAD_PHASES } from "~/world/tuning";

const FORT_BODIES = Object.keys(FORTS) as FortBody[];

test("every share of a base's health has its own plate", () => {
  // base.wgsl reads a phase of 1 or more, with no swing, as "breaks n-th".
  for (const body of ["home", ...FORT_BODIES] as const) {
    const breaks = STATIONS[body].flatMap(({ rig }: PartDef) =>
      rig && !rig.swing && rig.phase >= 1 ? [rig.phase] : [],
    );
    expect([...new Set(breaks)].sort(), body).toEqual(
      Array.from({ length: BASE_PLATES }, (_, i) => i + 1),
    );
  }
  expect(baseWGSL).toContain(`const PLATES = ${BASE_PLATES}.0;`);
});

test("every enemy base has a body of its own, with one eye in the middle", () => {
  const bodies = STAGES.flatMap((s) => s.entries).flatMap((e) =>
    e.fort ? [e.fort.body] : [],
  );
  expect(new Set(bodies).size).toBe(bodies.length);
  for (const body of bodies)
    expect(
      FORTS[body].filter((p: PartDef) => p.color === "eye").map((p) => p.pos),
    ).toEqual([[0, 0, 0.1]]);
});

test("only the armor breaks off a base, never its eye or the pad's heart", () => {
  for (const parts of Object.values(STATIONS)) {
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
