// The mesh behind the selection outline: the picked parts, with one shared
// normal at each corner so the grown copy keeps its faces together.

import { assembleShipMesh } from "~/hull/bake";
import type { PartDef, V3 } from "~/hull/catalog";
import type { Mesh } from "~/render/mesh";

/** Floats per vertex: position, normal, colour. */
const STRIDE = 9;

const cornerNormals = (data: Float32Array): Map<string, V3> => {
  const sums = new Map<string, V3>();
  for (let o = 0; o < data.length; o += STRIDE) {
    const key = cornerKey(data, o);
    const sum = sums.get(key) ?? [0, 0, 0];
    for (let i = 0; i < 3; i++) sum[i] += data[o + 3 + i];
    sums.set(key, sum);
  }
  return sums;
};

const cornerKey = (data: Float32Array, o: number): string =>
  `${data[o].toFixed(4)},${data[o + 1].toFixed(4)},${data[o + 2].toFixed(4)}`;

export const outlineMesh = (
  parts: readonly { readonly part: PartDef; readonly color: V3 }[],
): Mesh => {
  const shells = parts.map(({ part: { rig: _, ...part }, color }) => {
    const { data } = assembleShipMesh([part]);
    const normals = cornerNormals(data);
    for (let o = 0; o < data.length; o += STRIDE) {
      const [x, y, z] = normals.get(cornerKey(data, o)) ?? [0, 0, 1];
      const size = Math.hypot(x, y, z) || 1;
      data.set([x / size, y / size, z / size, ...color], o + 3);
    }
    return data;
  });
  const data = new Float32Array(
    shells.reduce((sum, shell) => sum + shell.length, 0),
  );
  let end = 0;
  for (const shell of shells) {
    data.set(shell, end);
    end += shell.length;
  }
  return { data, vertexCount: data.length / STRIDE, hasColor: true };
};
