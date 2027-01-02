// FrameInstances: the single value that crosses the overlay → renderer seam.
// The overlay projects the World into these packed instance arrays; the
// renderer only reads named fields. The caps and instance layouts live here
// because they describe the projection (how many of each entity a frame may
// carry, and how each record packs) — the GPU pipeline consumes them.

import type { ShipClass } from "~/hull/catalog";
import { GEAR_CHANNELS, type Gear } from "~/hull/gear";
import type { HullId } from "~/hull/ids";
import type { StationBody } from "~/hull/stations";
import { instanceLayout } from "~/render/mesh-pass";
import type { SceneView } from "~/render/scenery";
import type { Limbs } from "./limbs";

// --- Sprite/overlay quad instances (space shooter sprites and vector rings) ---

export const FLOATS_PER_INSTANCE = 12; // posSize(4) + rotShape(4) + color(4)
// Headroom for a busy fight: ~14 sprites/ace-ship × 12 ships + bolts + missiles
// + mines + shrapnel + bursts + field furniture. overlay.push warns if exceeded.
export const MAX_INSTANCES = 768;

// --- 3D mesh instances (rocks, shields). Each layout is the single source of
// truth for its float count, vertex attributes, and named packing offsets.
// WGSL @location structs must list fields in this same order. ---
export const MAX_ROCKS = 128;
export const MAX_SHIELDS = 16; // ship shields
export const MAX_STATIONS = 16;
// prettier-ignore
export const ROCK_LAYOUT = instanceLayout([
  "cx",
  "cy",
  "radius",
  "form", // center pad only: which form it has, and how far into the next
  "rx",
  "ry",
  "rz",
  // rock: what it is made of (`beltRock` in hazards.ts). Station: how far it is
  // awake: 1 as a ship comes near, 2 once it has closed on one.
  "stuff",
  "r",
  "g",
  "b",
  "damage",
]);
export const SHIELD_LAYOUT = instanceLayout([
  "cx",
  "cy",
  "radius",
  "strength",
  "r",
  "g",
  "b",
  "flash",
]);
// 3D hull instances (ship.wgsl / drydock share this shape). One pass per ship
// class, so each class's baked part-assembly mesh draws all its ships at once.
export const MAX_MESH_SHIPS = 16;
// prettier-ignore
const SHIP_FIELDS = [
  "cx",
  "cy",
  "radius",
  "roll",
  "heading",
  "tilt",
  "wavePhase", // spine articulation: temporal wave phase (per ship)
  "bendCurve", // spine articulation: signed turn lean (per ship)
  "amp", // articulation row: effective wave amplitude (drive-scaled)
  "freq", // spatial frequency along the spine
  "headStiff", // y above which the hull is rigid
  "segLen", // 0 = smooth flex; > 0 = hinged rigid segments
  "r",
  "g",
  "b",
  "alpha",
] as const;
// prettier-ignore
export const SHIP_LAYOUT = instanceLayout([
  ...SHIP_FIELDS,
  "dragX", // rigged hulls only: how hard limbs trail the body, ship-local
  "dragY",
  "clench", // 1 = limbs coiled for a shot, negative = flung open
  "gaze", // ship-local angle to the pilot, from the nose
  "moult", // changing form: 1 as it begins, 0 once the body has settled
  "heat", // light leaking through the skin while it does
  "limbRow", // where its limbs start in ShipBuckets.limbs, or -1
  "rend", // a dead boss coming apart: 0 whole, 1 all of it torn off and burnt
]);
// The pilot's own hull (hull/gear.ts): the same row, then what it has grown.
// Each vec4 is one row of GearIn in ship.wgsl; keep the order of GEAR_CHANNELS.
export const PILOT_LAYOUT = instanceLayout([
  ...SHIP_FIELDS,
  ...GEAR_CHANNELS,
  "flux", // lights the hull while any of it is changing
  "depth", // how much larger what is nearer the viewer is, 0 for a flat map
]);
// Engine jets, one instance per nozzle anchor per ship (plume.wgsl).
// Headroom for Ace hulls that mount up to 5 nozzles.
export const MAX_PLUMES = MAX_MESH_SHIPS * 6;
// prettier-ignore
export const PLUME_LAYOUT = instanceLayout([
  "cx",
  "cy",
  "radius",
  "roll",
  "heading",
  "tilt",
  "throttle",
  "phase",
  "nx",
  "ny",
  "nz",
  "w",
  "r",
  "g",
  "b",
  "alpha",
  "bend", // sideways drift of the jet, + to the ship's right
  "reach", // wake length in ship radii, 0 for none
  "drive", // CLASS_SLOT in hull/catalog.ts
  "depth", // as the hull it is on
]);

/** Per-class, per-tier hull instance buffers + engine plume instances for the mesh passes. */
export interface ShipBuckets {
  instances: Record<HullId, Float32Array<ArrayBuffer>[]>;
  counts: Record<HullId, number[]>;
  /** How each limb of the horrors is bent. */
  limbs: Limbs;
  /** The piloted ship's one instance, the class it flies this frame, and what
   * that hull has grown. */
  pilot: Float32Array<ArrayBuffer>;
  pilotClass: ShipClass | null;
  pilotGear: Gear | null;
  /** Its first sprite and its first jet. Both draw over every other hull. */
  pilotSprites: number;
  pilotPlumes: number;
  plumes: Float32Array<ArrayBuffer>;
  plumeCount: number;
}

/**
 * One frame's worth of packed instance data — everything the renderer needs
 * to draw a World, and nothing else. Arrays are reused across frames; only
 * the leading `*Count` records of each are valid.
 */
export interface FrameInstances {
  /** Sprite quads. Portals occupy the leading `portalCount` records so the
   * renderer can draw them under the 3D passes. */
  instances: Float32Array<ArrayBuffer>;
  count: number;
  portalCount: number;
  /** First sprite instance drawn over the hulls (shots and bursts). */
  topStart: number;
  rockInstances: Float32Array<ArrayBuffer>;
  rockCount: number;
  /** Of these, the last ones that are high over the hulls. */
  aloft: number;
  shieldInstances: Float32Array<ArrayBuffer>;
  shieldCount: number;
  stations: Float32Array<ArrayBuffer>;
  /** The body of each of these rows. */
  stationBodies: StationBody[];
  stationCount: number;
  ships: ShipBuckets;
  scene: SceneView;
}
