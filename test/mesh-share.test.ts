import { expect, test } from "bun:test";
import { makeShipMesh } from "~/hull/bake";
import { meshStride, shareVertices } from "~/render/mesh";

test("shareVertices keeps each corner and stores a shared vertex once", () => {
  const mesh = makeShipMesh("fighter");
  const stride = meshStride(mesh);
  const { data, order } = shareVertices(mesh);
  const at = (from: Float32Array, v: number): number[] =>
    Array.from(from.subarray(v * stride, (v + 1) * stride));
  const shared = new Float32Array(data.buffer);

  expect(order.length).toBe(mesh.vertexCount);
  for (const [corner, v] of order.entries())
    expect(at(shared, v)).toEqual(at(mesh.data, corner));
  expect(shared.length / stride).toBeLessThan(mesh.vertexCount / 2);
});
