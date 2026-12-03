import { expect, test } from "bun:test";
import { initWorld } from "~/world/init";
import { tick } from "~/world/tick";
import {
  CENTER_PAD_XP_CAP,
  CENTER_PAD_XP_LIFE,
  CENTER_PAD_XP_SHOTS,
  CENTER_PAD_XP_VALUE,
} from "~/world/tuning";
import {
  BOLT_VULCAN,
  type Bullet,
  CENTER_PAD,
  type Pickup,
  type World,
  XP_ORB_KIND,
} from "~/world/types";

const bulletAtCenterPad = (id: number): Bullet => ({
  id,
  x: CENTER_PAD.x,
  y: CENTER_PAD.y,
  vx: 0,
  vy: 0,
  angle: 0,
  life: 20,
  team: "cyan",
  rgb: [0, 0.78, 1],
  owner: 1,
  damage: 1,
  kind: BOLT_VULCAN,
  bounces: 0,
});

const xpOrbs = (w: World): Pickup[] =>
  w.pickups.items.filter((p) => p.kind === XP_ORB_KIND);

test("shooting the center pad ejects an XP orb every CENTER_PAD_XP_SHOTS hits", () => {
  const base = initWorld(42);
  const bullets = Array.from({ length: CENTER_PAD_XP_SHOTS }, (_, i) =>
    bulletAtCenterPad(i + 1),
  );
  const w0: World = {
    ...base,
    ships: { items: [], nextId: 1 },
    bullets: { items: bullets, nextId: bullets.length + 1 },
  };
  const w1 = tick(w0, 1, 100);
  expect(w1.bullets.items).toHaveLength(0);
  const orbs = xpOrbs(w1);
  expect(orbs).toHaveLength(1);
  expect(orbs[0]?.life).toBe(CENTER_PAD_XP_LIFE);
  expect(w1.centerPadHits).toBe(0);
});

test("collecting an ejected XP orb grants combat XP to the ship", () => {
  const base = initWorld(7);
  const ship = base.ships.items[0];
  expect(ship).toBeDefined();
  if (!ship) return;
  const orb: Pickup = {
    id: 999,
    x: ship.x,
    y: ship.y,
    vx: 0,
    vy: 0,
    kind: XP_ORB_KIND,
    bob: 0,
    life: CENTER_PAD_XP_LIFE,
  };
  const w0: World = {
    ...base,
    ships: { items: [{ ...ship, xp: 0, level: 1 }], nextId: base.ships.nextId },
    pickups: { items: [orb], nextId: 1000 },
  };
  const w1 = tick(w0, 1, 100);
  const after = w1.ships.items.find((s) => s.id === ship.id);
  expect(after).toBeDefined();
  expect(xpOrbs(w1)).toHaveLength(0);
  expect(after?.xp).toBe(CENTER_PAD_XP_VALUE);
});

test("center pad XP orb ejection respects CENTER_PAD_XP_CAP", () => {
  const base = initWorld(11);
  const shots = CENTER_PAD_XP_SHOTS * (CENTER_PAD_XP_CAP + 3);
  const bullets = Array.from({ length: shots }, (_, i) =>
    bulletAtCenterPad(i + 1),
  );
  const w0: World = {
    ...base,
    ships: { items: [], nextId: 1 },
    bullets: { items: bullets, nextId: bullets.length + 1 },
  };
  const w1 = tick(w0, 1, 100);
  expect(xpOrbs(w1)).toHaveLength(CENTER_PAD_XP_CAP);
});

test("uncollected XP orbs expire after their lifetime", () => {
  const base = initWorld(19);
  const orb: Pickup = {
    id: 999,
    x: CENTER_PAD.x + 15,
    y: CENTER_PAD.y,
    vx: 0,
    vy: 0,
    kind: XP_ORB_KIND,
    bob: 0,
    life: 2,
  };
  const w0: World = {
    ...base,
    ships: { items: [], nextId: 1 },
    pickups: { items: [...base.pickups.items, orb], nextId: 1000 },
  };
  const w1 = tick(w0, 1, 100);
  expect(xpOrbs(w1)).toHaveLength(1);
  expect(xpOrbs(w1)[0]?.life).toBe(1);
  const w2 = tick(w1, 1, 200);
  expect(xpOrbs(w2)).toHaveLength(0);
});
