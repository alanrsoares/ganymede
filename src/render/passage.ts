// The way down from one stage to the next, as pictures. The backdrop goes through
// an opening from the last place to the next one (background.wgsl, `Sight`). All
// that is left of the stage falls behind, and the pilot flies to where the next
// stage begins. Nothing here is in the world: the last world stands still.

import type { Entity, EntityList } from "~/engine/entities";
import { clamp01 } from "~/engine/physics";
import {
  ARENA,
  type Bullet,
  type LightCycle,
  type Scenery,
  type World,
} from "~/world";
import { iceOf } from "~/world/breath";
import { growGear } from "~/world/gear";
import { houseOf, type SceneView, sceneView, smooth } from "./scenery";

export const PASSAGE_MS = 4000;

export interface Passage {
  /** The stage that is won. */
  readonly from: World;
  /** The start of the next one. */
  readonly to: World;
  /** How far it is, 0..1. At 1 it is the start of the next stage. */
  readonly t: number;
}

interface Course {
  /** Windows that the pilot has gone on through the last stage. */
  readonly run: (t: number) => number;
  /** Windows from the start of the next stage at which the next place comes up. */
  readonly ahead: number;
  /** When the pilot goes in. */
  readonly cross: number;
}

/** The window goes on at the rate of the stage, in windows for the whole way. */
const GOES = 0.3;
const COURSE: Partial<Record<Scenery, Course>> = {
  // Down past the dead Seraph, and in by the seam of the ice.
  boneyard: { run: (t) => GOES * t + 4.6 * t * t, ahead: 1.8, cross: 0.62 },
  // It stops, and then it falls: the city goes up past the pilot.
  trench: {
    run: (t) => GOES * t * Math.exp(-9 * t) - 2.6 * Math.max(0, t - 0.22) ** 2,
    ahead: -1.5,
    cross: 0.6,
  },
  womb: { run: (t) => GOES * t + 0.5 * t * t, ahead: 1.5, cross: 0.55 },
};
const PLAIN: Course = { run: (t) => GOES * t, ahead: 0, cross: 0.5 };

const courseOf = ({ config }: World): Course =>
  COURSE[config.run?.stage?.scenery ?? "court"] ?? PLAIN;

const pilotOf = ({ ships, controlledShipId }: World): LightCycle | undefined =>
  ships.items.find((s) => s.id === controlledShipId);

const withPilot = (world: World, pilot?: LightCycle): World => {
  if (!pilot) return world;
  const others = world.ships.items.filter(
    (s) => s.id !== world.controlledShipId,
  );
  return {
    ...world,
    controlledShipId: pilot.id,
    ships: { ...world.ships, items: [...others, pilot] },
  };
};

/** The pilot at the start of the next stage. The first tick there puts on the
 * gear that the run holds, and this picture comes before it. */
const starting = (to: World): LightCycle | undefined => {
  const pilot = pilotOf(to);
  return pilot && { ...pilot, gear: growGear(pilot, to.run, 0) };
};

/** The hull that the pilot flies at `t`. As it goes in, it takes the cloak that
 * each stage begins with. */
const hullAt = (last: LightCycle, next: LightCycle, past: number) =>
  past < 0 || !next.gear
    ? last
    : { ...next, gear: { ...next.gear, cloak: clamp01(past / 0.1) } };

/** The pilot on the way, `y` from the top of the window. */
const pilotAt = (
  { from, to, t }: Passage,
  last: LightCycle,
  next: LightCycle,
): LightCycle => {
  const way = smooth(clamp01((t - 0.04) / 0.56));
  const y = last.y - from.scrollY;
  const turn = Math.atan2(
    Math.sin(next.angle - last.angle),
    Math.cos(next.angle - last.angle),
  );
  const pull = 4 * t * (1 - t);
  return {
    ...hullAt(last, next, t - courseOf(from).cross),
    x: last.x + (next.x - last.x) * way,
    y: y + (next.y - to.scrollY - y) * way,
    angle: last.angle + turn * smooth(clamp01(t / 0.2)),
    vx: last.vx * (1 - way),
    vy: last.vy + (next.vy - last.vy) * way - 2.4 * pull,
    lean: ((last.x - next.x) / 160) * way * (1 - way) * 4,
  };
};

const BODY = -1; // no ship of the world has this id
const ADRIFT_GENS = 200;

/** The boss of the first stage: dark, and the pilot goes down past it. */
const deadBoss = ({ from, t }: Passage, pilot: LightCycle): LightCycle[] => {
  const { boss, scenery } = from.config.run?.stage ?? {};
  if (scenery !== "boneyard" || !boss?.skin) return [];
  return [
    {
      ...pilot,
      id: BODY,
      skin: boss.skin,
      form: 2,
      level: boss.level,
      bodyRadius: boss.radius,
      gear: undefined,
      dark: ADRIFT_GENS,
      fuel: 0,
      invulnTime: 0,
      shield: 0,
      hitFlash: 0,
      x: 332 + 24 * t,
      y: from.scrollY - 0.42 * ARENA.h,
      vx: 0,
      vy: 0,
      lean: 0,
      angle: 0.5 + 0.9 * t,
    },
  ];
};

const EDGE = 12; // cells: what reaches into the window is seen
const LEAVES = 3; // times faster than the place does

/** What the window shows of the stage falls behind, and is out of sight when the
 * next place is there. What it does not show stays away. */
const leaving =
  ({ from, t }: Passage) =>
  <T extends Entity & { readonly y: number }>(
    list: EntityList<T>,
  ): EntityList<T> => {
    const off = LEAVES * (courseOf(from).run(t) - GOES * t) * ARENA.h;
    const seen = ({ y }: T) =>
      Math.abs(y - from.scrollY - ARENA.h / 2) < ARENA.h / 2 + EDGE;
    return {
      ...list,
      items: list.items.filter(seen).map((it) => ({ ...it, y: it.y + off })),
    };
  };

/** What was fired still flies. */
const flownOn = (b: Bullet, gens: number): Bullet => ({
  ...b,
  x: b.x + b.vx * gens,
  y: b.y + b.vy * gens,
});

/** The world to draw. */
export const passageWorld = (way: Passage): World => {
  const { from, to, t } = way;
  const next = starting(to);
  if (t >= 1 || !next) return withPilot(to, next);
  const gens = (t * PASSAGE_MS * from.config.tempo) / 1000;
  const scrollY = from.scrollY - courseOf(from).run(t) * ARENA.h;
  // A pilot who fell with the boss comes up from below.
  const below = { ...next, y: from.scrollY + 1.2 * ARENA.h };
  const at = pilotAt(way, pilotOf(from) ?? below, next);
  const pilot = { ...at, y: at.y + scrollY };
  const leave = leaving(way);
  return {
    ...withPilot({ ...from, ships: leave(from.ships) }, pilot),
    scrollY,
    asteroids: leave(from.asteroids),
    drones: leave(from.drones),
    mines: leave(from.mines),
    missiles: leave(from.missiles),
    pickups: leave(from.pickups),
    projectiles: leave(from.projectiles),
    bullets: {
      ...from.bullets,
      items: from.bullets.items
        .filter((b) => b.life > gens)
        .map((b) => flownOn(b, gens)),
    },
    adrift: {
      ids: [],
      hulls: [...(from.adrift?.hulls ?? []), ...deadBoss(way, pilot)],
    },
  };
};

/** What the backdrop draws behind this world. On the way down that is the last
 * place, with what the next one needs. */
export const viewOf = (
  world: World,
  cell: number,
  way?: Passage | null,
): SceneView => {
  if (!way || way.t >= 1) return sceneView(world, cell);
  const { from, to, t } = way;
  const { run, ahead } = courseOf(from);
  // The next place comes up fast, and stops where its stage begins.
  const off = ahead * (1 - clamp01((t - 0.3) / 0.7)) ** 3;
  const here = from.scrollY - run(t) * ARENA.h;
  const next = to.config.run?.stage?.scenery === "trench";
  return {
    ...sceneView(from, cell),
    ...(next ? { house: houseOf(to, cell), ice: iceOf(to) } : {}),
    passage: t,
    onward: (to.scrollY + off * ARENA.h - here) * cell,
  };
};
