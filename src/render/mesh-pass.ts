// A deep module for "draw an instanced 3D mesh": owns the mesh + instance
// buffers, the pipeline (with its vertex layout), the bind group, and the draw.
// The rock pass and the shield pass are two adapters of this one shape — adding
// a third 3D effect (a bloom sphere, a missile trail) is one more config object,
// not another ~57 lines of copy-pasted pipeline wiring.

import { type Mesh, meshStride, type Span, shareVertices } from "./mesh";

// Mesh vertices live at fixed high shader locations so per-instance attributes
// (0..N-1) never collide with them, regardless of how many an instance has.
const MESH_POS_LOC = 6;
const MESH_NRM_LOC = 7;
const MESH_RIG_LOC = [9, 10, 12]; // one vec4 each (meshes with `rigged`)
const LATE_ROW_LOC = [11, 13, 14]; // instance rows past the sixth fit in between
const MESH_COL_LOC = 8; // optional per-vertex rgb (meshes with `hasColor`)

/**
 * One source of truth for an instance layout. `fields` is a flat list of scalar
 * names (length a multiple of 4; use `"_"` for padding). It yields the float
 * count, the `float32x4` vertex attributes, and `idx` for named packing so a
 * caller writes `data[o + L.idx.radius]` instead of a magic `data[o + 2]`.
 * Insert a field and every offset shifts in lock-step — the WGSL `@location`
 * struct is the only thing left to keep in the same order.
 */
export interface InstanceLayout<T extends string> {
  readonly floats: number;
  readonly attrs: GPUVertexAttribute[];
  readonly idx: Record<T, number>;
}
export const instanceLayout = <T extends string>(
  fields: readonly T[],
): InstanceLayout<T> => ({
  floats: fields.length,
  attrs: Array.from({ length: fields.length / 4 }, (_, i) => ({
    shaderLocation: i < MESH_POS_LOC ? i : LATE_ROW_LOC[i - MESH_POS_LOC],
    offset: i * 16,
    format: "float32x4" as const,
  })),
  idx: Object.fromEntries(fields.map((f, i) => [f, i])) as Record<T, number>,
});

export interface MeshPass {
  /** Upload `count` instances from `data`, from the `first` on, and draw them
   * into `pass`: the whole mesh, or only these spans of it. */
  draw(
    pass: GPURenderPassEncoder,
    data: Float32Array,
    count: number,
    first?: number,
    spans?: readonly Span[],
  ): void;
  /** Swap the geometry and keep the pipeline. Same vertex layout and constants only. */
  setMesh(mesh: Mesh): void;
}

export interface MeshPassSpec<T extends string> {
  format: GPUTextureFormat;
  uniformBuffer: GPUBuffer;
  mesh: Mesh;
  shader: string;
  layout: InstanceLayout<T>;
  maxInstances: number;
  blend?: GPUBlendState; // omit for opaque
  resources?: readonly GPUBindingResource[]; // bindings 1, 2, … after the uniforms
  depthFormat: GPUTextureFormat;
  depthWrite: boolean;
  depthCompare: GPUCompareFunction;
}

// The per-vertex buffer layout: pos + normal, plus rgb at MESH_COL_LOC when the
// mesh carries per-vertex colour.
const meshVertexBufferLayout = (mesh: Mesh): GPUVertexBufferLayout => ({
  arrayStride: meshStride(mesh) * 4,
  stepMode: "vertex",
  attributes: [
    { shaderLocation: MESH_POS_LOC, offset: 0, format: "float32x3" },
    { shaderLocation: MESH_NRM_LOC, offset: 12, format: "float32x3" },
    ...(mesh.hasColor
      ? [
          {
            shaderLocation: MESH_COL_LOC,
            offset: 24,
            format: "float32x3" as const,
          },
        ]
      : []),
    ...(mesh.rigged
      ? MESH_RIG_LOC.map((shaderLocation, i) => ({
          shaderLocation,
          offset: 36 + i * 16,
          format: "float32x4" as const,
        }))
      : []),
  ],
});

const createPipeline = <T extends string>(
  device: GPUDevice,
  spec: MeshPassSpec<T>,
): GPURenderPipeline => {
  const { mesh, layout } = spec;
  const module = device.createShaderModule({ code: spec.shader });
  return device.createRenderPipeline({
    layout: "auto",
    vertex: {
      module,
      entryPoint: mesh.entry ?? (mesh.rigged ? "vsRigged" : "vs"),
      buffers: [
        {
          arrayStride: layout.floats * 4,
          stepMode: "instance",
          attributes: layout.attrs,
        },
        meshVertexBufferLayout(mesh),
      ],
    },
    fragment: {
      module,
      entryPoint: "fs",
      constants: mesh.constants,
      targets: [{ format: spec.format, blend: spec.blend }],
    },
    // Y is flipped in clip space, which reverses winding on screen; skip culling.
    primitive: { topology: "triangle-list", cullMode: "none" },
    depthStencil: {
      format: spec.depthFormat,
      depthWriteEnabled: spec.depthWrite,
      depthCompare: spec.depthCompare,
    },
  });
};

const uploadMesh = (device: GPUDevice, mesh: Mesh) => {
  const { data, order } = shareVertices(mesh);
  const upload = (from: Uint32Array<ArrayBuffer>, usage: number) => {
    const buffer = device.createBuffer({
      size: from.byteLength,
      usage: usage | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(buffer, 0, from);
    return buffer;
  };
  return {
    vertices: upload(data, GPUBufferUsage.VERTEX),
    order: upload(order, GPUBufferUsage.INDEX),
    corners: mesh.vertexCount,
  };
};

export const createMeshPass = <T extends string>(
  device: GPUDevice,
  spec: MeshPassSpec<T>,
): MeshPass => {
  const { layout } = spec;
  let mesh = uploadMesh(device, spec.mesh);
  const instanceBuffer = device.createBuffer({
    size: spec.maxInstances * layout.floats * 4,
    usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
  });
  const pipeline = createPipeline(device, spec);
  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: spec.uniformBuffer } },
      ...(spec.resources ?? []).map((resource, i) => ({
        binding: i + 1,
        resource,
      })),
    ],
  });

  return {
    draw(pass, data, count, first = 0, spans = [[0, mesh.corners]]) {
      if (count === 0 || mesh.corners === 0) return;
      device.queue.writeBuffer(
        instanceBuffer,
        first * layout.floats * 4,
        data,
        first * layout.floats,
        count * layout.floats,
      );
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bindGroup);
      pass.setVertexBuffer(0, instanceBuffer);
      pass.setVertexBuffer(1, mesh.vertices);
      pass.setIndexBuffer(mesh.order, "uint32");
      for (const [from, corners] of spans)
        pass.drawIndexed(corners, count, from, 0, first);
    },
    setMesh(next) {
      mesh.vertices.destroy();
      mesh.order.destroy();
      mesh = uploadMesh(device, next);
    },
  };
};
