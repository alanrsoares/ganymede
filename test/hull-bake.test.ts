import { describe, expect, test } from "bun:test";
import { assembleShipMesh, buildPrim } from "~/hull/bake";
import { type PartDef, RECIPES, SHIP_CLASSES } from "~/hull/catalog";

describe("bevelSlab prim", () => {
  test("beveled slab bakes a finite, non-degenerate mesh", () => {
    const mesh = assembleShipMesh([
      {
        prim: { kind: "slab", tx: 0.5, tz: 0.5, bevel: 0.12 },
        scale: [1, 1, 1],
        pos: [0, 0, 0],
        color: "bone",
      },
    ]);
    // 3 side bands x 8 quads x 2 tris + 2 octagon caps x 6 tris = 60 tris.
    expect(mesh.vertexCount).toBe(180);
    for (let i = 0; i < mesh.vertexCount * 9; i++) {
      expect(Number.isFinite(mesh.data[i])).toBe(true);
    }
  });

  test("bevel 0 (or absent) falls back to the plain 12-tri slab", () => {
    const plain = buildPrim({ kind: "slab", tx: 0.5, tz: 0.5 });
    const zero = buildPrim({ kind: "slab", tx: 0.5, tz: 0.5, bevel: 0 });
    expect(plain.faces.length).toBe(12);
    expect(zero.faces.length).toBe(12);
  });

  test("beveled slab stays inside the unit slab's bounds", () => {
    const prim = buildPrim({ kind: "slab", tx: 1, tz: 1, bevel: 0.2 });
    for (const [x, y, z] of prim.verts) {
      expect(Math.abs(x)).toBeLessThanOrEqual(0.5 + 1e-9);
      expect(Math.abs(y)).toBeLessThanOrEqual(0.5 + 1e-9);
      expect(Math.abs(z)).toBeLessThanOrEqual(0.5 + 1e-9);
    }
  });
});

describe("centipede segmentation", () => {
  const base: PartDef = {
    prim: { kind: "slab", tx: 0.3, tz: 0.5, bevel: 0.1 },
    scale: [0.3, 1.6, 0.25],
    pos: [0, 0.1, 0],
    color: "bone",
  };

  test("seg n bakes n plates (n× the solid part's triangles)", () => {
    const solid = assembleShipMesh([base]);
    const chain = assembleShipMesh([{ ...base, seg: 5 }]);
    expect(chain.vertexCount).toBe(solid.vertexCount * 5);
    for (let i = 0; i < chain.vertexCount * 9; i++) {
      expect(Number.isFinite(chain.data[i])).toBe(true);
    }
  });

  test("plates stay inside the part's Y span and march tail→nose", () => {
    const chain = assembleShipMesh([{ ...base, seg: 4 }]);
    let minY = Infinity;
    let maxY = -Infinity;
    for (let v = 0; v < chain.vertexCount; v++) {
      const y = chain.data[v * 9 + 1];
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    // Overlap never pushes a plate past the original prim's ends by more
    // than half the extra plate height.
    const half = base.scale[1] / 2;
    const slack = (base.scale[1] / 4) * 0.5;
    expect(minY).toBeGreaterThanOrEqual(base.pos[1] - half - slack);
    expect(maxY).toBeLessThanOrEqual(base.pos[1] + half + slack);
  });

  test("seg 1, 0 or absent bakes the single solid prim", () => {
    const solid = assembleShipMesh([base]);
    expect(assembleShipMesh([{ ...base, seg: 1 }]).vertexCount).toBe(
      solid.vertexCount,
    );
    expect(assembleShipMesh([{ ...base, seg: 0 }]).vertexCount).toBe(
      solid.vertexCount,
    );
  });

  test("segmented recipes survive the JSON round-trip", () => {
    const revived = JSON.parse(JSON.stringify({ ...base, seg: 6 })) as PartDef;
    expect(revived.seg).toBe(6);
    expect(assembleShipMesh([revived]).vertexCount).toBeGreaterThan(0);
  });
});

describe("hull recipes", () => {
  test("every stock hull bakes finite geometry", () => {
    for (const cls of SHIP_CLASSES) {
      const mesh = assembleShipMesh(RECIPES[cls]);
      expect(mesh.vertexCount).toBeGreaterThan(0);
      for (let i = 0; i < mesh.vertexCount * 9; i++) {
        if (!Number.isFinite(mesh.data[i])) {
          throw new Error(`${cls}: non-finite float at ${i}`);
        }
      }
    }
  });

  test("an edited recipe re-bakes after a serialize round-trip", () => {
    // The drydock loop: edit a working copy, persist as JSON, re-bake.
    const parts = JSON.parse(JSON.stringify(RECIPES.scout)) as PartDef[];
    parts[0].scale = [0.5, 2.0, 0.3];
    parts[0].color = "acid";
    const revived = JSON.parse(JSON.stringify(parts)) as PartDef[];
    expect(revived).toEqual(parts);
    const mesh = assembleShipMesh(revived);
    expect(mesh.vertexCount).toBeGreaterThan(0);
    for (let i = 0; i < mesh.vertexCount * 9; i++) {
      expect(Number.isFinite(mesh.data[i])).toBe(true);
    }
  });
});

test("a wing with a wild finger count bakes as the nearest real one", () => {
  const wing = (fingers: number) =>
    buildPrim({
      kind: "wing",
      span: 1,
      fingers,
      spread: 1.6,
      torn: 0.3,
      skin: true,
    });
  expect(wing(4.5)).toEqual(wing(5));
  expect(wing(1e9)).toEqual(wing(6));
  expect(wing(Number.NaN)).toEqual(wing(2));
});

test("a layer of plumage lies flat, fades along each feather and survives junk", () => {
  const layer = (quills: number) =>
    buildPrim({ kind: "plumage", span: 1.4, quills, long: 0.5, torn: 0.3 });
  const { verts, normals = [], reach = [], fade = [] } = layer(11);
  expect(verts).toHaveLength(normals.length);
  // Every feather faces the viewer, and none is longer than the wing.
  for (const n of normals) expect(n[2]).toBeGreaterThan(0.5);
  for (const v of verts) expect(Math.hypot(v[0], v[1])).toBeLessThan(1.6);
  expect(Math.max(...reach)).toBeGreaterThan(0.9);
  // Eleven dark roots and eleven pale ends.
  const each = fade.length / 11;
  for (let i = 0; i < 11; i++) {
    expect(fade[i * each]).toBeCloseTo(0.3, 9);
    expect(fade[(i + 1) * each - 1]).toBe(1);
  }
  expect(layer(Number.NaN)).toEqual(layer(1));
  expect(layer(1e9)).toEqual(layer(24));
  expect(layer(1).verts.flat().every(Number.isFinite)).toBe(true);
});

test("a drape hangs alike on both sides, opens to the front and survives junk", () => {
  const cloth = (over: object) =>
    buildPrim({
      kind: "drape",
      length: 1,
      line: [0.1, 0.5],
      open: [0.2, 0.2],
      deep: 1,
      folds: 8,
      fold: 0.2,
      sag: 0,
      torn: 0.3,
      from: 0,
      to: 1,
      ...over,
    });
  const { verts, normals = [] } = cloth({});
  const row = verts.slice(0, 33); // 32 columns, both edges
  row.forEach((v, i) => {
    expect(v[0]).toBeCloseTo(-row[32 - i][0], 9);
    expect(v[1]).toBeCloseTo(row[32 - i][1], 9);
  });
  // Nothing hangs in the opening, and every normal leaves the body.
  for (const [x, , z] of verts)
    if (z > 0) expect(Math.abs(x)).toBeGreaterThan(z * 0.7);
  normals.forEach((n, i) => {
    expect(n[0] * verts[i][0] + n[2] * verts[i][2]).toBeGreaterThan(-1e-6);
  });
  const junk = cloth({ line: [Number.NaN], open: undefined, folds: 1e9 });
  expect(junk.verts.flat().every(Number.isFinite)).toBe(true);
});
