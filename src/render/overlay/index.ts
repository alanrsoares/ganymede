// view: projects the immutable World into a flat sprite instance buffer for
// gpu.ts. It only reads the world. Animation is derived from `now`, but
// for the limbs of a horror, which remember how they swung (limbs.ts).

import { prefersReducedMotion } from "~/drydock/env";
import { HULL_IDS, type HullId, tiersOf } from "~/hull/ids";
import { type Passage, viewOf } from "~/render/passage";
import { CLIP, clipLayer } from "~/render/sprites";
import { hasArenaFurniture, type LightCycle, type World } from "~/world";
import { BOSS_BURST_GENS } from "~/world/tuning";
import { drawCourt } from "./court";
import { drawDagon, packIce } from "./dagon";
import {
  drawLockReticle,
  drawRallyBeacon,
  drawStations,
  type StationRows,
} from "./field";
import { drawFortFloors, drawForts } from "./forts";
import {
  FLOATS_PER_INSTANCE,
  type FrameInstances,
  MAX_BASES,
  MAX_CENTER_PADS,
  MAX_INSTANCES,
  MAX_MESH_SHIPS,
  MAX_PLUMES,
  MAX_ROCKS,
  MAX_SHIELDS,
  PILOT_LAYOUT,
  PLUME_LAYOUT,
  ROCK_LAYOUT,
  SHIELD_LAYOUT,
  SHIP_LAYOUT,
  type ShipBuckets,
} from "./frame";
import { drawGaze } from "./gaze";
import { drawAmbushSeals, drawHalfway, type Look } from "./halfway";
import {
  drawCarried,
  drawMines,
  drawPickups,
  drawRocks,
  drawShrapnel,
} from "./hazards";
import { drawHound } from "./hound";
import { createLimbs } from "./limbs";
import { deadHull, packPiece } from "./migo";
import { drawPiper } from "./piper";
import {
  drawBolts,
  drawBursts,
  drawCastSigns,
  drawDrones,
  drawMissiles,
} from "./projectiles";
import { createPusher, type PushFn } from "./push";
import { drawRites } from "./rites";
import { drawBossPage, drawFocusCore, drawShips } from "./ships";
import { drawShutGate, drawStructures } from "./structures";

export interface OverlayFrame {
  /** Drawing-buffer pixels per cell — `fieldViewport().scale`. */
  cellPx: number;
  now: number;
  world: World;
  /** The ship of the last pilot who fell. It is no part of the world. */
  wreck?: LightCycle | null;
  showHp: boolean;
  /** Graphics-tier particle budget, 0..1. Defaults to the full frame. */
  detail?: number;
  /** The way down that `world` is a picture of (passage.ts). */
  passage?: Passage | null;
  /** How far the gate has shut round the pilot who stays, 0..1. */
  shut?: number | null;
}

export interface Overlay {
  build(frame: OverlayFrame): FrameInstances;
}

// Re-export the seam value so consumers can `import { … } from "~/render/overlay"`.
export * from "./frame";

/** Under this the graphics are low: no ring that fills the screen, and a plain
 * smoke. */
const FULL_DETAIL = 0.5;

const drawDynamicEntities = (
  push: PushFn,
  getCount: () => number,
  rockInstances: Float32Array<ArrayBuffer>,
  shieldInstances: Float32Array<ArrayBuffer>,
  ships: ShipBuckets,
  cellPx: number,
  cellPy: number,
  now: number,
  world: World,
  wreck: LightCycle | null,
  showHp: boolean,
  detail: number,
) => {
  const dark = [wreck, deadHull(world), ...(world.adrift?.hulls ?? [])].filter(
    (s) => s !== null,
  );
  let rockCount = drawRocks(rockInstances, cellPx, cellPy, now, world);
  drawBossPage(push, cellPx, cellPy, world);
  drawMines(push, cellPx, cellPy, world);
  rockCount = drawShrapnel(
    rockInstances,
    rockCount,
    cellPx,
    cellPy,
    now,
    world,
    detail,
  );
  const lying = rockCount;
  rockCount = packIce(rockInstances, lying, cellPx, world);
  rockCount = packPiece(rockInstances, rockCount, cellPx, world);
  // A boss flies apart over its own ichor, or the splash would hide the pieces.
  const flung = (world.boss?.dying ?? 0) >= BOSS_BURST_GENS;
  if (flung) drawBursts(push, cellPx, cellPy, now, world);
  const exhaustL = clipLayer(CLIP.exhaust, 0, now);
  drawMissiles(push, cellPx, cellPy, now, world, exhaustL);
  const shieldCount = drawShips(
    push,
    getCount,
    shieldInstances,
    ships,
    cellPx,
    cellPy,
    now,
    world,
    dark,
    showHp,
  );
  drawDrones(push, cellPx, cellPy, now, world);
  // Everything from here draws over the hulls: a shot must never hide behind a
  // body, and a body that bursts must burst in front of itself.
  const topStart = getCount();
  drawFocusCore(push, cellPx, cellPy, world);
  drawCarried(push, cellPx, now, world);
  drawPickups(push, cellPx, cellPy, now, world);
  drawBolts(push, cellPx, cellPy, now, world);
  if (!flung) drawBursts(push, cellPx, cellPy, now, world);

  return { rockCount, aloft: rockCount - lying, shieldCount, topStart };
};

// Per-class, per-tier hull instance buffers for the 3D ship passes.
const createShipBuckets = (): ShipBuckets => ({
  instances: Object.fromEntries(
    HULL_IDS.map((cls) => [
      cls,
      tiersOf(cls).map(
        () => new Float32Array(MAX_MESH_SHIPS * SHIP_LAYOUT.floats),
      ),
    ]),
  ) as Record<HullId, Float32Array<ArrayBuffer>[]>,
  counts: Object.fromEntries(
    HULL_IDS.map((cls) => [cls, tiersOf(cls).map(() => 0)]),
  ) as Record<HullId, number[]>,
  limbs: createLimbs(),
  pilot: new Float32Array(PILOT_LAYOUT.floats),
  pilotClass: null,
  pilotGear: null,
  pilotSprites: 0,
  pilotPlumes: 0,
  plumes: new Float32Array(MAX_PLUMES * PLUME_LAYOUT.floats),
  plumeCount: 0,
});

// One frame's worth of reusable instance arrays (overwritten every build).
// Key names match the build() return shape so the frame can spread them.
const createOverlayBuffers = () => ({
  instances: new Float32Array(MAX_INSTANCES * FLOATS_PER_INSTANCE),
  rockInstances: new Float32Array(MAX_ROCKS * ROCK_LAYOUT.floats),
  shieldInstances: new Float32Array(MAX_SHIELDS * SHIELD_LAYOUT.floats),
  baseInstances: new Float32Array(MAX_BASES * ROCK_LAYOUT.floats),
  centerPadInstances: new Float32Array(MAX_CENTER_PADS * ROCK_LAYOUT.floats),
  ships: createShipBuckets(),
});

/** Arena furniture belongs to the all-range field. A scroll stage flies past
 * fixed structures that sit at world zero, so it draws none of them, but for its
 * halfway fight. */
const drawArena = (
  push: PushFn,
  rows: StationRows,
  cell: number,
  now: number,
  world: World,
  look: Look,
) => {
  const { flip } = world;
  if (flip) return drawHalfway(push, rows, cell, now, world, flip, look);
  return hasArenaFurniture(world)
    ? drawStations(push, rows, cell, now, world)
    : { baseCount: 0, centerPadCount: 0 };
};

const drawFloor = (
  push: PushFn,
  cell: number,
  now: number,
  world: World,
  still: boolean,
  detail: number,
  shut: number | null,
): void => {
  drawStructures(push, cell, world);
  drawCourt(push, cell, world);
  drawDagon(push, cell, world, still);
  drawHound(push, cell, world, still, detail < FULL_DETAIL);
  drawPiper(push, cell, world, still);
  drawGaze(push, cell, world);
  drawFortFloors(push, cell, cell, now, world);
  drawAmbushSeals(push, cell, world);
  drawRites(push, cell, now, world);
  drawCastSigns(push, cell, cell, now, world);
  if (shut !== null) drawShutGate(push, cell, world, shut, still);
};

export const createOverlay = (still = prefersReducedMotion()): Overlay => {
  const bufs = createOverlayBuffers();
  const { push, reset, getCount } = createPusher(bufs.instances);

  return {
    build: ({ cellPx, now, world, passage, shut = null, ...rest }) => {
      const { wreck = null, showHp, detail = 1 } = rest;
      reset();
      // Cells are square on screen, so the two axes take the same scale. Every
      // draw helper names both: one value twice is the seam, not a coincidence.

      // The floor goes FIRST so it occupies the leading instances: the renderer
      // draws that slice before the 3D passes, letting objects fly over it.
      const { baseCount, centerPadCount } = drawArena(
        push,
        bufs,
        cellPx,
        now,
        world,
        { still, ring: !still && detail >= FULL_DETAIL },
      );
      drawFloor(push, cellPx, now, world, still, detail, shut);
      const portalCount = getCount();

      if (hasArenaFurniture(world)) {
        drawRallyBeacon(push, cellPx, cellPx, now, world);
        drawLockReticle(push, cellPx, cellPx, now, world);
      }
      const { rockCount, aloft, shieldCount, topStart } = drawDynamicEntities(
        push,
        getCount,
        bufs.rockInstances,
        bufs.shieldInstances,
        bufs.ships,
        cellPx,
        cellPx,
        now,
        world,
        wreck,
        showHp,
        detail,
      );

      return {
        ...bufs,
        count: getCount(),
        portalCount,
        topStart,
        rockCount,
        aloft,
        shieldCount,
        baseCount: drawForts(
          bufs.baseInstances,
          baseCount,
          cellPx,
          cellPx,
          now,
          world,
        ),
        centerPadCount,
        scene: viewOf(world, cellPx, passage),
      };
    },
  };
};
