import { expect, test } from "bun:test";
import { outlineMesh } from "~/drydock/outline";
import type { PartDef } from "~/hull/catalog";

const box: PartDef = {
  prim: { kind: "slab", tx: 1, tz: 1 },
  scale: [1, 1, 1],
  pos: [0, 0, 0],
  color: "bone",
};

test("every corner of a part has one normal, so the outline has no gaps", () => {
  const { data, vertexCount } = outlineMesh([{ part: box, color: [1, 0, 0] }]);
  const corners = new Map<string, Set<string>>();
  for (let i = 0; i < vertexCount; i++) {
    const v = [...data.slice(i * 9, i * 9 + 9)].map((n) => n.toFixed(3));
    const at = v.slice(0, 3).join();
    corners.set(at, (corners.get(at) ?? new Set()).add(v.slice(3, 6).join()));
    expect(v.slice(6)).toEqual(["1.000", "0.000", "0.000"]);
  }
  expect(corners.size).toBe(8);
  for (const normals of corners.values()) expect(normals.size).toBe(1);
});

test("nothing selected is an empty mesh", () => {
  expect(outlineMesh([]).vertexCount).toBe(0);
});
