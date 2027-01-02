// view: background furniture — bases, portals, heal pads, the center pad and
// the rally beacon. Pure — reads world, animation is derived from `now`.

import { clamp01, lerp } from "~/engine/physics";
import { seen } from "~/render/palette";
import { SHAPE } from "~/render/sprites";
import {
  CENTER_PAD,
  HEAL_PADS,
  PORTALS,
  TEAM_BASES,
  teamByName,
  type World,
} from "~/world";
import {
  BASE_MAX_HP,
  BASE_RADIUS,
  CENTER_PAD_PHASE_GENS,
  CENTER_PAD_PHASES,
  type CenterPadPhase,
  centerPadPhase,
  WARD_REACH,
} from "~/world/tuning";
import { MAX_BASES, ROCK_LAYOUT } from "./frame";
import { PICKUP_RGB } from "./hazards";
import type { PushFn, Rgba } from "./push";

type Rgb = readonly [number, number, number];

// The circle each structure stands in (overlay.wgsl `ward`). These go in the
// leading sprites, so the structures and the ships are drawn over them.
export const WARD = {
  base: 0,
  heal: 1,
  hp: 2,
  fuel: 3,
  shield: 4,
  cast: 5,
} as const;
// The sprite quad is a tenth wider than its size (overlay.wgsl `vs`).
export const wardSize = (r: number, cell: number) => (r * cell) / 1.1;

const drawWard = (
  push: PushFn,
  at: { readonly x: number; readonly y: number },
  r: number,
  cellPx: number,
  cellPy: number,
  [red, green, blue]: Rgb,
  alpha: number,
  layer: number,
): void =>
  push(
    (at.x + 0.5) * cellPx,
    (at.y + 0.5) * cellPy,
    wardSize(r, cellPx),
    wardSize(r, cellPy),
    0,
    SHAPE.ward,
    [red, green, blue, alpha],
    layer,
  );

// One 3D structure: a small fixed tilt shows its depth, and it turns slowly.
export function writeStation(
  instances: Float32Array<ArrayBuffer>,
  slot: number,
  px: number,
  py: number,
  radius: number,
  spin: number,
  rgb: Rgb,
  damage: number,
  form = 0,
): void {
  const R = ROCK_LAYOUT.idx;
  const o = slot * ROCK_LAYOUT.floats;
  instances[o + R.cx] = px;
  instances[o + R.cy] = py;
  instances[o + R.radius] = radius;
  instances[o + R.form] = form;
  instances[o + R.rx] = 0.2;
  instances[o + R.ry] = -0.12;
  instances[o + R.rz] = spin;
  instances[o + R.r] = rgb[0];
  instances[o + R.g] = rgb[1];
  instances[o + R.b] = rgb[2];
  instances[o + R.damage] = damage;
}

// 0..1; nothing stands where a base was razed or a team does not play.
const baseHealth = (world: World, name: string): number =>
  clamp01((world.baseHp[name] ?? 0) / BASE_MAX_HP);

// How far the ward reaches past the walls: about the reach of the base's pull.
const drawBaseWards = (
  push: PushFn,
  cellPx: number,
  cellPy: number,
  world: World,
): void => {
  for (const base of TEAM_BASES) {
    const hp = baseHealth(world, base.name);
    if (hp <= 0) continue;
    const alpha = 0.5 + 0.25 * hp;
    drawWard(
      push,
      base,
      WARD_REACH,
      cellPx,
      cellPy,
      seen(base.rgb),
      alpha,
      // Below 1, or a whole base would read as the next kind.
      WARD.base + Math.min(0.999, hp),
    );
  }
};

/** Pack the team bases. Their plates show their health (hull/stations.ts). */
function drawBases(
  baseInstances: Float32Array<ArrayBuffer>,
  cellPx: number,
  cellPy: number,
  now: number,
  world: World,
): number {
  let count = 0;
  for (const base of TEAM_BASES) {
    const hp = baseHealth(world, base.name);
    if (hp <= 0 || count >= MAX_BASES) continue;
    writeStation(
      baseInstances,
      count,
      (base.x + 0.5) * cellPx,
      (base.y + 0.5) * cellPy,
      BASE_RADIUS * cellPx,
      now * 0.00025 + count,
      seen(base.rgb),
      1 - hp,
    );
    count++;
  }
  return count;
}

// The light of the dream below, seen from far off: cold and thin, so that no
// portal shines like a shot. The pair turns opposite ways (layer = spin sign).
const PORTAL_LIGHT: Rgba = [0.36, 0.78, 0.62, 1];

function drawPortals(push: PushFn, cellPx: number, cellPy: number): void {
  PORTALS.forEach((gate, i) => {
    push(
      (gate.x + 0.5) * cellPx,
      (gate.y + 0.5) * cellPy,
      gate.r * 1.75 * cellPx,
      gate.r * 1.75 * cellPy,
      0,
      SHAPE.vortex,
      PORTAL_LIGHT,
      i === 0 ? 1 : -1,
    );
  });
}

const HEAL_RGB: Rgb = PICKUP_RGB[0];

// The resource the center pad gives now colours its light, the same as the
// pickups, so a glance tells you what holding it is worth.
const PHASE_COLOR: Record<CenterPadPhase, Rgb> = {
  hp: HEAL_RGB,
  fuel: [1.0, 0.65, 0.1],
  shield: [0.4, 0.78, 1.0],
};

/** Share of the current phase still to run, 1 to 0. */
export const phaseLeft = (age: number): number =>
  1 - (age % CENTER_PAD_PHASE_GENS) / CENTER_PAD_PHASE_GENS;

const MORPH_GENS = 55; // it starts to change this long before it gives the next

/** The form of the pad (base.wgsl `formOf`): 3 is the globes, 4 the burning eye,
 * 5 the stone, and what lies between is on the way to the next. */
export const padForm = (age: number): number => {
  const n = CENTER_PAD_PHASES.length;
  const left = CENTER_PAD_PHASE_GENS - (age % CENTER_PAD_PHASE_GENS);
  const phase = Math.floor(age / CENTER_PAD_PHASE_GENS) % n;
  return n + phase + clamp01(1 - left / MORPH_GENS);
};

/** The colour of the light, which changes with the form. */
const padRgb = (age: number): Rgb => {
  const n = CENTER_PAD_PHASES.length;
  const form = padForm(age);
  const from = PHASE_COLOR[CENTER_PAD_PHASES[Math.floor(form) % n]];
  const to = PHASE_COLOR[CENTER_PAD_PHASES[(Math.floor(form) + 1) % n]];
  const mix = (i: 0 | 1 | 2) => lerp(from[i], to[i], form % 1);
  return [mix(0), mix(1), mix(2)];
};

/** The burning eye turns: a third of a circle at a time, which its three tusks hide,
 * so it can start and stop with no jump. */
const padSpin = (age: number): number =>
  centerPadPhase(age) === "fuel"
    ? ((Math.PI * 2) / 3) * 3 * (1 - phaseLeft(age))
    : 0;

function drawWards(
  push: PushFn,
  cellPx: number,
  cellPy: number,
  world: World,
): void {
  drawBaseWards(push, cellPx, cellPy, world);
  for (const pad of HEAL_PADS)
    drawWard(push, pad, pad.r, cellPx, cellPy, HEAL_RGB, 0.8, WARD.heal);
  const phase = centerPadPhase(world.age);
  drawWard(
    push,
    CENTER_PAD,
    CENTER_PAD.r,
    cellPx,
    cellPy,
    padRgb(world.age),
    0.95,
    // Below 1, or a full clock would read as the next kind.
    WARD[phase] + Math.min(0.999, phaseLeft(world.age)),
  );
}

/** Pack the center pad: the star the arena turns round. */
function drawCenterPad(
  centerPadInstances: Float32Array<ArrayBuffer>,
  cellPx: number,
  cellPy: number,
  now: number,
  world: World,
): number {
  writeStation(
    centerPadInstances,
    0,
    (CENTER_PAD.x + 0.5) * cellPx,
    (CENTER_PAD.y + 0.5) * cellPy,
    CENTER_PAD.r * cellPx,
    now * 0.0001 + padSpin(world.age),
    padRgb(world.age),
    0,
    padForm(world.age),
  );
  return 1;
}

export interface StationRows {
  readonly baseInstances: Float32Array<ArrayBuffer>;
  readonly centerPadInstances: Float32Array<ArrayBuffer>;
}

/** All that stands in an arena. The circles and the portals go to `push`: they
 * lie on the floor, under all else. */
export const drawStations = (
  push: PushFn,
  { baseInstances, centerPadInstances }: StationRows,
  cell: number,
  now: number,
  world: World,
) => {
  drawWards(push, cell, cell, world);
  drawPortals(push, cell, cell);
  return {
    baseCount: drawBases(baseInstances, cell, cell, now, world),
    centerPadCount: drawCenterPad(centerPadInstances, cell, cell, now, world),
  };
};

// Hostile-red reticle over the piloted ship's locked target: two counter-
// rotating rings so it reads as an active lock, not scenery.
export function drawLockReticle(
  push: PushFn,
  cellPx: number,
  cellPy: number,
  now: number,
  world: World,
) {
  const { ax, ay } = world.controlKeys;
  if (world.lockedTargetId == null || ax || ay) return;
  const t = world.ships.items.find((s) => s.id === world.lockedTargetId);
  if (!t) return;
  const px = (t.x + 0.5) * cellPx;
  const py = (t.y + 0.5) * cellPy;
  const pulse = 0.5 + 0.5 * Math.sin(now / 120);
  const r = (7 + pulse * 1.6) * cellPx;
  push(px, py, r, r, now / 380, SHAPE.ring, [1, 0.28, 0.3, 0.9]);
  push(px, py, r * 1.5, r * 1.5, -now / 560, SHAPE.ring, [
    1,
    0.45,
    0.4,
    0.3 + pulse * 0.3,
  ]);
}

export function drawRallyBeacon(
  push: PushFn,
  cellPx: number,
  cellPy: number,
  now: number,
  world: World,
) {
  if (!world.rally) return;
  const team = teamByName.get(world.rally.team);
  const rgb = seen(team?.rgb ?? [0.8, 0.9, 1.0]);
  const px = (world.rally.x + 0.5) * cellPx;
  const py = (world.rally.y + 0.5) * cellPy;
  const fade = clamp01(world.rally.ttl / 360);
  const pulse = 0.5 + 0.5 * Math.sin(now / 140);
  const radius = (13 + pulse * 5) * cellPx;
  push(px, py, radius, radius, now / 650, SHAPE.ring, [
    rgb[0],
    rgb[1],
    rgb[2],
    (0.42 + pulse * 0.32) * fade,
  ]);
  push(px, py, 2.6 * cellPx, 2.6 * cellPy, Math.PI / 4, SHAPE.rect, [
    rgb[0],
    rgb[1],
    rgb[2],
    0.9 * fade,
  ]);
}
