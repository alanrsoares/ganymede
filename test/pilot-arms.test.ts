import { expect, test } from "bun:test";
import { ACTION_ID } from "~/runtime/bindings";
import { ABILITIES } from "~/ui/abilities";
import { buildRunConfig } from "~/ui/arcade-lobby";
import {
  ARENA,
  initArcadeWorld,
  type LightCycle,
  NO_KEYS,
  STAGES,
  update,
  type World,
} from "~/world";

/** Stage 1 at its start, with one enemy `y` below the top of the screen. */
const scene = (x: number, y: number): World => {
  const w = initArcadeWorld(
    5,
    buildRunConfig("fighter", "hard", "stage", STAGES[0]),
  );
  const pilot = pilotOf(w);
  const enemy: LightCycle = {
    ...pilot,
    id: w.ships.nextId,
    colorName: "orange",
    x,
    y: ARENA.y0 + y,
  };
  return {
    ...w,
    lockedTargetId: enemy.id,
    ships: {
      ...w.ships,
      nextId: enemy.id + 1,
      items: [{ ...pilot, x: 240, y: ARENA.y0 + 200, fireCooldown: 0 }, enemy],
    },
  };
};

const pilotOf = (w: World): LightCycle => {
  const pilot = w.ships.items.find((s) => s.id === w.controlledShipId);
  if (!pilot) throw new Error("no pilot");
  return pilot;
};

const missilesAfterTap = (w: World) =>
  update({ kind: "action", actionId: ACTION_ID.missile }, w).missiles.items
    .length;

test("a new Fighter fires a missile at an enemy high on the screen", () => {
  const w = scene(240, 10); // 190 cells away
  expect(ABILITIES[1]?.state(pilotOf(w))).toBe("ready");
  expect(missilesAfterTap(w)).toBe(1);
});

test("a missile takes no enemy that is still off the screen", () => {
  expect(missilesAfterTap(scene(240, -5))).toBe(0);
});

test("the gun follows the right stick, not the lock", () => {
  const fired = (keys: { ax?: number; ay?: number }) => {
    const w = update(
      { kind: "controlKeys", ...NO_KEYS, space: true, ...keys },
      scene(240, 60),
    );
    return update({ kind: "tick", steps: 1, now: 0 }, w).bullets.items[0];
  };
  const locked = fired({});
  expect(locked && Math.abs(locked.vx) < 0.2 && locked.vy < 0).toBe(true);
  const byHand = fired({ ax: 1, ay: 0 });
  expect(byHand && byHand.vx > 0.9 * Math.hypot(byHand.vx, byHand.vy)).toBe(
    true,
  );
});
