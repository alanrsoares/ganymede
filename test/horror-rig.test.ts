// The limb rig: what gets baked per vertex, and the pose the sim asks for.
import { expect, test } from "bun:test";
import { makeHullMesh } from "~/hull/bake";
import { HORROR_IDS, HORRORS } from "~/hull/horrors";
import { meshStride } from "~/render/mesh";
import { bossClench, clenchFor } from "~/render/overlay/horror-pose";

test("every horror has limbs that move, and no two share a beat", () => {
  for (const id of HORROR_IDS) {
    const limbs = HORRORS[id].filter((p) => p.rig?.kind === "limb");
    expect(limbs.length).toBeGreaterThan(0);
    for (const l of limbs)
      expect(Math.abs(l.rig?.swing ?? 0)).toBeGreaterThan(0.05);
    const beats = limbs.map((l) => l.rig?.phase.toFixed(3));
    expect(new Set(beats).size).toBeGreaterThan(1);
  }
});

test("a limb vertex carries a still root, a free tip and its hinge", () => {
  const mesh = makeHullMesh("dreamer", 1);
  const n = meshStride(mesh);
  expect(n).toBe(21);
  const reach: number[] = [];
  for (let i = 0; i < mesh.data.length; i += n)
    if (mesh.data[i + 12] === 0 && mesh.data[i + 14] !== 0)
      reach.push(mesh.data[i + 11]);
  expect(Math.min(...reach)).toBe(0);
  expect(Math.max(...reach)).toBe(1);
});

test("player hulls keep the plain vertex", () => {
  expect(meshStride(makeHullMesh("fighter", 1))).toBe(9);
});

test("a boss that fires twice a second still moves slowly", () => {
  const reload = 24;
  for (let gen = 0; gen < 400; gen++) {
    const at = (g: number) => bossClench(g * 20, reload - (g % reload));
    expect(Math.abs(at(gen + 1) - at(gen))).toBeLessThan(0.05);
  }
});

test("limbs coil before a shot without ever snapping", () => {
  expect(clenchFor(0)).toBe(0);
  expect(clenchFor(200)).toBe(0);
  expect(clenchFor(7)).toBeGreaterThan(0.9);
  for (let f = 0; f < 60; f++)
    expect(Math.abs(clenchFor(f + 1) - clenchFor(f))).toBeLessThan(0.3);
});

test("a boneless arm carries its rest curve, mirrored on the far side; a wing does not", () => {
  const mesh = makeHullMesh("dreamer", 1);
  const n = meshStride(mesh);
  const curls = new Set<number>();
  let blades = 0;
  for (let i = 0; i < mesh.data.length; i += n) {
    if (mesh.data[i + 12] !== 0 || mesh.data[i + 14] === 0) continue;
    if (mesh.data[i + 19] > 0) curls.add(mesh.data[i + 18]);
    else blades++;
  }
  expect(blades).toBeGreaterThan(0);
  expect(curls.size).toBeGreaterThan(4);
  for (const c of curls) expect(curls.has(-c)).toBe(true);
});
