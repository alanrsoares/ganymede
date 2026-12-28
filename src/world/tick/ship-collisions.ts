import { elastic, normalize } from "~/engine/physics";
import { goesDark } from "~/world/adrift";
import { isMoored } from "~/world/forts";
import { deltaX, deltaY, distX, distY, wrapX, wrapY } from "~/world/math";
import { isOverEdge, isUnder } from "~/world/mini-boss";
import {
  diesOnStage,
  goreOf,
  HIT_COOLDOWN,
  meleeDamage,
  SCORE_KILL,
} from "~/world/tuning";
import {
  ARENA,
  BURST_EXPLOSION,
  type LightCycle,
  type Mutable,
} from "~/world/types";
import { gridSelfPairs, type PairList, SHIP_PAIR_BAND } from "./broadphase";
import { hit, killShip, maybeRamShock, replace, type TickCtx } from "./context";

type Ship = Mutable<LightCycle>;

// Hull hard-contact gap (px): overlapping ships bounce apart to at least this
// centre distance, so hulls never stack into a single blob.
const CONTACT_DIST = 13;
const BOSS_SHOVE = 3; // cells/gen a hull is thrown off a boss body

/** Contact distance for a pair: a boss is solid across most of its body. */
const contactDist = (a: Ship, b: Ship): number =>
  Math.max(
    CONTACT_DIST,
    Math.max(a.bodyRadius ?? 0, b.bodyRadius ?? 0) * 0.8 + 4,
  );

// Nothing in the field can shove a boss: the other hull takes the whole bounce.
function bounceOffBoss(boss: Ship, s: Ship): void {
  const [ux, uy] = normalize(
    [deltaX(boss.x, s.x), deltaY(boss.y, s.y)],
    [0, 1],
  );
  const gap = contactDist(boss, s);
  s.x = wrapX(boss.x + ux * gap);
  s.y = wrapY(boss.y + uy * gap);
  s.vx = ux * BOSS_SHOVE + boss.vx;
  s.vy = uy * BOSS_SHOVE + boss.vy;
}

/** Elastic bounce + heading update + positional separation for a ship pair. */
function bounceShips(a: Ship, b: Ship): void {
  const nx = deltaX(a.x, b.x);
  const ny = deltaY(a.y, b.y);
  const [va, vb] = elastic(
    [a.vx, a.vy],
    [b.vx, b.vy],
    [nx, ny],
    a.level,
    b.level,
  );
  a.vx = va[0];
  a.vy = va[1];
  b.vx = vb[0];
  b.vy = vb[1];
  const da = normalize(va, [a.dx, a.dy]);
  const db = normalize(vb, [b.dx, b.dy]);
  a.dx = da[0];
  a.dy = da[1];
  b.dx = db[0];
  b.dy = db[1];
  const dist = Math.hypot(nx, ny) || 1;
  const push = (CONTACT_DIST - dist) / 2;
  if (push <= 0) return;
  const ux = nx / dist;
  const uy = ny / dist;
  a.x = wrapX(a.x - ux * push);
  a.y = wrapY(a.y - uy * push);
  b.x = wrapX(b.x + ux * push);
  b.y = wrapY(b.y + uy * push);
}

// Move one resource toward an equal fill fraction between two ships, conserving
// total units (a transfer, not free regen): the fuller ship gives, the emptier
// receives, capped by the giver's supply and the receiver's headroom.
function balance(
  aCur: number,
  aMax: number,
  bCur: number,
  bMax: number,
  rate: number,
): [number, number] {
  if (aMax <= 0 || bMax <= 0) return [aCur, bCur];
  const gap = aCur / aMax - bCur / bMax;
  if (Math.abs(gap) < 0.01) return [aCur, bCur];
  const amt = Math.abs(gap) * Math.min(aMax, bMax) * rate;
  if (gap > 0) {
    const give = Math.min(amt, aCur, bMax - bCur);
    return [aCur - give, bCur + give];
  }
  const give = Math.min(amt, bCur, aMax - aCur);
  return [aCur + give, bCur - give];
}

// Semitouch: two allies drifting close top-and-tail each other, trickling hp,
// shield and fuel from whoever has more toward whoever has less — a squad that
// flies together stays evenly supplied instead of merging into one.
function exchangeResources(a: Ship, b: Ship, steps: number): void {
  const rate = Math.min(0.5, 0.05 * steps);
  [a.hp, b.hp] = balance(a.hp, a.maxHp, b.hp, b.maxHp, rate);
  [a.shield, b.shield] = balance(
    a.shield,
    a.maxShield,
    b.shield,
    b.maxShield,
    rate,
  );
  [a.fuel, b.fuel] = balance(a.fuel, a.maxFuel, b.fuel, b.maxFuel, rate);
}

/** Resolve who dies after a trade of blows; award kills and queue reinforcements. */
function resolveDeaths(ctx: TickCtx, a: Ship, b: Ship): void {
  const dieA = a.hp <= 0;
  const dieB = b.hp <= 0;
  if (!dieA && !dieB) return;
  const bursting = [a, b].filter(
    (s) => s.hp <= 0 && !diesOnStage(s) && !goesDark(ctx.world, s),
  );
  if (bursting.length > 0)
    ctx.burstAt.push({
      x: Math.floor((a.x + b.x) / 2),
      y: Math.floor((a.y + b.y) / 2),
      kind: BURST_EXPLOSION,
      gore: bursting.map(goreOf).find((g) => g !== undefined),
    });
  if (dieA) {
    ctx.removed.add(a.id);
    ctx.score[b.colorName] += SCORE_KILL;
    replace(ctx);
  }
  if (dieB) {
    ctx.removed.add(b.id);
    ctx.score[a.colorName] += SCORE_KILL;
    replace(ctx);
  }
}

// Two enemies collide → bounce, then (off i-frames) ram each other. Each side's
// hull damage is meleeDamage(attacker, defender): scaled by the attacker's class
// ram, the counter-web bonus, its rank, and the defender's melee resistance — so
// a rammer crushing its countered prey trades far better than a scout tapping a
// heavy.
function dogfight(ctx: TickCtx, a: Ship, b: Ship): void {
  if (a.bodyRadius) bounceOffBoss(a, b);
  else if (b.bodyRadius) bounceOffBoss(b, a);
  else bounceShips(a, b);
  if (a.hitCooldown > 0 || b.hitCooldown > 0) return;
  hit(ctx, a, meleeDamage(b, a), "melee", b.id);
  hit(ctx, b, meleeDamage(a, b), "melee", a.id);
  a.hitCooldown = HIT_COOLDOWN;
  b.hitCooldown = HIT_COOLDOWN;
  maybeRamShock(ctx, a); // L5 rammer capstone: hull slam → area shockwave
  maybeRamShock(ctx, b);
  resolveDeaths(ctx, a, b);
}

// Hard-contact radius² (ships overlapping) vs the wider semitouch band² where
// allies swap resources without touching.
const SEMITOUCH_D2 = 484; // 22px

// One ally/enemy pair already known to be within the semitouch band (`d2`).
// Allies swap resources and bounce apart on overlap; enemies dogfight on contact.
function resolvePair(ctx: TickCtx, a: Ship, b: Ship, d2: number): void {
  const contact = contactDist(a, b);
  if (a.colorName === b.colorName) {
    // Escorts neither prop up a boss's health nor knock it off its path.
    if (a.bodyRadius || b.bodyRadius) return;
    exchangeResources(a, b, ctx.steps);
    if (d2 < contact * contact) bounceShips(a, b); // still separate on overlap
  } else if (d2 < contact * contact) {
    dogfight(ctx, a, b);
  }
}

// Narrow-phase for one candidate index pair: skip if either ship is already
// gone, recompute the LIVE toroidal distance (positions may have shifted from an
// earlier bounce this tick), gate the semitouch band, then resolve. Both the
// brute nested loop and the broad-phase list route through here, so the gate has
// a single definition.
function collidePair(ctx: TickCtx, i: number, j: number): void {
  const { moved, removed } = ctx;
  const a = moved[i];
  const b = moved[j];
  if (removed.has(a.id) || removed.has(b.id)) return;
  // A base stands on the floor, so ships fly over it.
  if ([a, b].some((s) => isMoored(s) || isUnder(s))) return;
  const dx = distX(a.x, b.x);
  const dy = distY(a.y, b.y);
  const d2 = dx * dx + dy * dy;
  if (d2 < SEMITOUCH_D2 && !isOverEdge(a, b)) resolvePair(ctx, a, b, d2);
}

/**
 * Ship ↔ ship dogfights (enemies) and resource exchange (allies).
 *
 * With no `pairs`, the brute O(n²) nested loop (visit order = i ascending, then
 * j > i). Given a candidate `pairs` list — a lexicographically-sorted superset
 * of every semitouch pair, from `gridSelfPairs` (CPU) or a GPU broad-phase — the
 * identical visit order and per-pair gate are replayed, so the outcome matches
 * the nested loop bit-for-bit while skipping the far-apart pairs.
 */
export function resolveShipCollisions(ctx: TickCtx, pairs?: PairList | null) {
  if (pairs) {
    for (let k = 0; k < pairs.length; k += 2)
      collidePair(ctx, pairs[k], pairs[k + 1]);
    return;
  }
  const n = ctx.moved.length;
  for (let i = 0; i < n; i++) {
    if (ctx.removed.has(ctx.moved[i].id)) continue;
    for (let j = i + 1; j < n; j++) collidePair(ctx, i, j);
  }
}

/** Ship×ship candidate pairs, or null when the arena is too small to grid
 * (→ resolveShipCollisions runs the brute nested loop). */
export const shipCollisionPairs = (ctx: TickCtx): PairList | null =>
  gridSelfPairs(ctx.moved, ARENA, SHIP_PAIR_BAND);

/** Kill every ship whose team base has been destroyed. */
export function eliminateBaselessTeams(ctx: TickCtx) {
  // Arcade bases are just wave-spawn anchors (defeat is by lives, not bases), so
  // a razed base must NOT wipe its team: otherwise once the pilot levels up and
  // razes an enemy base, every freshly-mustered wave for that team is annihilated
  // the next tick → wave clears → spawns → wiped → a runaway that blasts through
  // hundreds of waves in a flash. (It would also insta-game-over on a razed cyan
  // base.) Base elimination is an autobattle-only rule.
  if (ctx.world.run) return;
  for (const s of ctx.moved) {
    if (!ctx.removed.has(s.id) && ctx.baseHp[s.colorName] <= 0) {
      killShip(ctx, s);
    }
  }
}
