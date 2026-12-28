// view: weapon effects — bolts, missiles and blast bursts. Pure — reads
// world, animation is derived from `now`.

import { either } from "~/render/palette";
import {
  BLAST,
  BLAST_SEEDS,
  BOLT_CLIPS,
  clipLayer,
  SHAPE,
} from "~/render/sprites";
import {
  BOLT_SPIT,
  BURST_ARC,
  BURST_COUNTER,
  BURST_DETONATION,
  BURST_EMP,
  BURST_EXPLOSION,
  BURST_IMPACT,
  BURST_MUZZLE,
  BURST_RITE,
  BURST_ROCK,
  BURST_SHIELD,
  BURST_SIGN,
  type Burst,
  type LightCycle,
  type World,
} from "~/world";
import {
  BREAK_RADIUS,
  burstLife,
  DRONE_RADIUS,
  EMP_RADIUS,
  EXPLOSION_DURATION,
  hitRadius,
} from "~/world/tuning";
import { WARD, wardSize } from "./field";
import { beltRock } from "./hazards";
import { drawPilotShot, pilotBlast } from "./pilot-shots";
import type { PushFn, Rgba } from "./push";
import { floorOf, pilotZoom, shownAlong } from "./ships";

// Rim colours of the living shots, by BOLT_* from BOLT_SPIT up. All stay in the
// hot violet-to-coral band that no pickup, pilot bolt or backdrop uses, so the
// shape names the attack and the colour still says "enemy".
const SHOT_RIM: readonly Rgba[] = [
  [1.0, 0.2, 0.6, 1], // spit
  [1.0, 0.26, 0.34, 1], // barb
  [1.0, 0.24, 0.72, 1], // scale
  [0.88, 0.3, 1.0, 1], // larva
  [1.0, 0.2, 0.5, 1], // spore
  [0.74, 0.34, 1.0, 1], // hook
  [1.0, 0.4, 0.3, 1], // splinter
  [1.0, 0.3, 0.26, 1], // tooth
  [1.0, 0.16, 0.36, 1], // eye
];
// Pale, because a yellow reads as an ember eye to green-blind sight.
export const SAFE_SHOT: Rgba = [1.0, 1.0, 0.6, 1];
/** Half-extent (cells) of a shot's quad; its white core stays near hit size. */
const SHOT_SIZE = 5.4;

const drawSpawnShot = (
  push: PushFn,
  x: number,
  y: number,
  angle: number,
  kind: number,
  id: number,
  cellPx: number,
  cellPy: number,
) => {
  const shot = Math.max(0, kind - BOLT_SPIT);
  push(
    x,
    y,
    SHOT_SIZE * cellPx,
    SHOT_SIZE * cellPy,
    angle,
    SHAPE.spawn,
    either(SHOT_RIM[shot] ?? SHOT_RIM[0], SAFE_SHOT),
    shot + ((id * 0.618) % 1) * 0.98,
  );
};

const drawScrollBolt = (
  push: PushFn,
  id: number,
  x: number,
  y: number,
  angle: number,
  rgb: readonly [number, number, number],
  kind: number,
  isPlayer: boolean,
  cellPx: number,
  cellPy: number,
  layers: readonly number[],
) => {
  if (!isPlayer) {
    drawSpawnShot(push, x, y, angle, kind, id, cellPx, cellPy);
    return;
  }
  push(x, y, 1.1 * cellPx, 4.4 * cellPy, angle, SHAPE.bolt, [...rgb, 0.62]);
  push(
    x,
    y,
    2.1 * cellPx,
    4 * cellPy,
    angle,
    SHAPE.sprite,
    [1, 1, 1, 0.62],
    layers[kind] ?? layers[0],
  );
};

/** The sim puts a flash where the nose is on a flat map. On a floor the nose is
 * nearer to the middle of the hull. */
const atNose = (burst: Burst, pilot: LightCycle, pitch: number): Burst => {
  if (pitch === 0 || burst.kind !== BURST_MUZZLE) return burst;
  const angle = burst.rot ?? 0;
  const back = hitRadius(pilot) * (1 - shownAlong(angle, pitch));
  const [x, y] = [Math.sin(angle) * back, Math.cos(angle) * back];
  return { ...burst, x: burst.x - x, y: burst.y - y };
};

/** The fire of the pilot's stage gun, with its flashes and its hits. It is drawn
 * first, so no enemy shot is ever under it. */
const drawPilotFire = (
  push: PushFn,
  cellPx: number,
  cellPy: number,
  now: number,
  world: World,
): void => {
  const pilot = world.ships.items.find((s) => s.id === world.controlledShipId);
  const pitch = floorOf(world);
  for (const burst of world.bursts.items) {
    const it = pilot ? atNose(burst, pilot, pitch) : burst;
    if (burst.look) drawBlast(push, it, cellPx, cellPy, now, world);
  }
  for (const b of world.bullets.items) {
    if (!b.look) continue;
    const away = pilot
      ? Math.hypot(b.x - pilot.x, b.y - pilot.y) / pilotZoom(world)
      : undefined;
    drawPilotShot(push, b, b.look, cellPx, cellPy, away);
  }
};

// Weapon bolts — a shader-drawn streak (team glow + tapered tips) with the
// shooter class's SpaceRage projectile sprite riding on top. In scroll mode,
// hostile bullets switch to living shots with a white core and player fire
// stays translucent so enemy patterns always read clearly.
export function drawBolts(
  push: PushFn,
  cellPx: number,
  cellPy: number,
  now: number,
  world: World,
) {
  const boltW = 1.15;
  const boltL = 4.6;
  const layers = BOLT_CLIPS.map((c) => clipLayer(c, 0, now)); // free-running
  const isScroll = world.config.format === "scroll";
  const playerTeam = world.config.run?.playerTeam;
  drawPilotFire(push, cellPx, cellPy, now, world);
  for (const b of world.bullets.items) {
    if (b.look) continue;
    const x = (b.x + 0.5) * cellPx;
    const y = (b.y + 0.5) * cellPy;
    if (isScroll) {
      drawScrollBolt(
        push,
        b.id,
        x,
        y,
        b.angle,
        b.rgb,
        b.kind,
        b.team === playerTeam,
        cellPx,
        cellPy,
        layers,
      );
      continue;
    }
    // Shader streak underneath — team-tinted glow + tapered tips.
    push(x, y, boltW * cellPx, boltL * cellPy, b.angle, SHAPE.bolt, [
      b.rgb[0],
      b.rgb[1],
      b.rgb[2],
      1.0,
    ]);
    // Projectile sprite on top, keeping its native colour (untinted).
    push(
      x,
      y,
      2.2 * cellPx,
      4.2 * cellPy,
      b.angle,
      SHAPE.sprite,
      [1, 1, 1, 1],
      layers[b.kind] ?? layers[0],
    );
  }
}

// Escort drones — a team-tinted orbiting orb: a soft glow disc around a bright
// core, throbbing gently out of phase per slot so a ring of them shimmers.
// (SHAPE.solid is a soft radial disc; SHAPE.ring is a HUD reticle, not a circle.)
export function drawDrones(
  push: PushFn,
  cellPx: number,
  cellPy: number,
  now: number,
  world: World,
) {
  for (const d of world.drones.items) {
    const x = (d.x + 0.5) * cellPx;
    const y = (d.y + 0.5) * cellPy;
    const [r, g, b] = d.rgb;
    const pulse = 0.7 + 0.3 * Math.sin(now * 0.02 + d.slot * 2.1);
    // Soft team-tinted glow.
    push(
      x,
      y,
      DRONE_RADIUS * 2.6 * cellPx,
      DRONE_RADIUS * 2.6 * cellPy,
      0,
      SHAPE.solid,
      [r, g, b, 0.35 * pulse],
    );
    // Bright white-hot core with a hint of team tint.
    push(
      x,
      y,
      DRONE_RADIUS * 1.1 * cellPx,
      DRONE_RADIUS * 1.1 * cellPy,
      0,
      SHAPE.solid,
      [
        Math.min(1, r * 0.5 + 0.6),
        Math.min(1, g * 0.5 + 0.6),
        Math.min(1, b * 0.5 + 0.6),
        0.95,
      ],
    );
  }
}

// Seeking missiles — vapor trail receding behind a pulsing exhaust,
// team-tinted plasma body, white-hot warhead tip (which the bloom pass
// flares). All oriented to the missile's heading.
export function drawMissiles(
  push: PushFn,
  cellPx: number,
  cellPy: number,
  now: number,
  world: World,
  exhaustL: number,
) {
  for (const mi of world.missiles.items) {
    const mx = (mi.x + 0.5) * cellPx;
    const my = (mi.y + 0.5) * cellPy;
    const hx = Math.sin(mi.angle);
    const hy = Math.cos(mi.angle);
    const px = -hy; // perpendicular, for trail wobble
    const py = hx;
    // Vapor trail: soft grey puffs fading back along the flight path.
    for (let k = 1; k <= 5; k++) {
      const d = k * 2.3;
      const fade = 1 - k / 6;
      const wob = Math.sin(now * 0.02 + k + mi.id) * k * 0.35;
      const psz = (1.6 + k * 0.55) * cellPx;
      push(
        mx - hx * d * cellPx + px * wob * cellPx,
        my - hy * d * cellPy + py * wob * cellPy,
        psz,
        psz,
        0,
        SHAPE.solid,
        [0.72, 0.74, 0.82, 0.22 * fade],
      );
    }
    // Pulsing exhaust flare at the tail.
    const flare = 2.2 + 0.6 * Math.sin(now * 0.05 + mi.id);
    push(
      mx - hx * 2.6 * cellPx,
      my - hy * 2.6 * cellPy,
      flare * cellPx,
      flare * cellPy,
      mi.angle,
      SHAPE.sprite,
      [1.0, 0.6, 0.2, 0.95],
      exhaustL,
    );
    // Plasma body.
    push(mx, my, 1.5 * cellPx, 3.6 * cellPy, mi.angle, SHAPE.bolt, [
      mi.rgb[0],
      mi.rgb[1],
      mi.rgb[2],
      1.0,
    ]);
    // White-hot tip.
    push(
      mx + hx * 1.6 * cellPx,
      my + hy * 1.6 * cellPy,
      1.1 * cellPx,
      1.1 * cellPy,
      0,
      SHAPE.solid,
      [1.0, 1.0, 1.0, 1.0],
    );
  }
}

/** How a blast of each kind looks: its drawing, half-extent in cells, how long it
 * takes, and its colour where the shooter's own would not do. */
interface BlastLook {
  readonly blast: number;
  readonly reach: number;
  readonly life: number;
  readonly tint?: Rgba;
}

const FIRE: BlastLook = {
  blast: BLAST.fire,
  reach: 17,
  life: EXPLOSION_DURATION,
};
const BLAST_LOOK: Readonly<Record<number, BlastLook>> = {
  [BURST_EXPLOSION]: FIRE,
  [BURST_DETONATION]: { ...FIRE, blast: BLAST.proton, reach: 12 },
  // The ring runs out to the edge of the damage, so its size is a fact.
  [BURST_EMP]: { ...FIRE, blast: BLAST.wave, reach: EMP_RADIUS },
  [BURST_SHIELD]: { ...FIRE, blast: BLAST.ripple, reach: 16 },
  [BURST_MUZZLE]: { blast: BLAST.muzzle, reach: 8, life: 110 },
  [BURST_IMPACT]: { blast: BLAST.impact, reach: 7, life: 170 },
  // A counter hit pays more, so it burns gold and longer, whoever fired.
  [BURST_COUNTER]: {
    blast: BLAST.counter,
    reach: 12,
    life: 240,
    tint: [1, 0.82, 0.4, 1],
  },
  [BURST_ROCK]: { ...FIRE, blast: BLAST.rubble },
};
/** A rock has no colour of its own to throw. */
const STONE: Rgba = [0.5, 0.46, 0.42, 1];

function drawBlast(
  push: PushFn,
  burst: Burst,
  cellPx: number,
  cellPy: number,
  now: number,
  world: World,
) {
  const usual = BLAST_LOOK[burst.kind] ?? FIRE;
  const look = burst.look
    ? { ...usual, ...pilotBlast(burst.kind, burst.look) }
    : usual;
  const t = (now - burst.start) / look.life;
  if (t < 0 || t >= 1) return;
  const [r, g, b] =
    burst.kind === BURST_ROCK ? beltRock(world).rgb : (burst.rgb ?? STONE);
  const reach = burst.reach ?? look.reach;
  push(
    (burst.x + 0.5) * cellPx,
    (burst.y + 0.5) * cellPy,
    reach * cellPx,
    reach * cellPy,
    burst.rot ?? 0, // muzzle flash points along the shot
    SHAPE.blast,
    look.tint ?? [r, g, b, 1],
    look.blast * BLAST_SEEDS + (burst.id % BLAST_SEEDS) + t * 0.98,
  );
}

// Chain-lightning arc, drawn as a proper bolt: a fractal-jagged path from
// (x,y)→(x2,y2) that re-strikes a few times over its short life (crackle),
// stroked as a wide soft halo under a bright white-hot core, with a couple of
// forked side-branches and a flash at each struck node.
const ARC_LIFE = 220; // ms the lightning flickers before it clears
type Pt = readonly [number, number];

// Deterministic 0..1 hash of one scalar (cheap sin-hash).
const hash1 = (n: number) => {
  const v = Math.sin(n) * 43758.5453;
  return v - Math.floor(v);
};

// One bolt-shape segment between two points. Oriented with the game's (sin,cos)
// heading convention (rot = atan2(dx,dy)) so the streak lies ALONG the path —
// the length axis is the quad's local.y (see overlay.wgsl bolt branch).
const boltSeg = (
  push: PushFn,
  a: Pt,
  b: Pt,
  halfW: number,
  rgb: readonly [number, number, number],
  alpha: number,
) => {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  push(
    (a[0] + b[0]) / 2,
    (a[1] + b[1]) / 2,
    halfW,
    len / 2,
    Math.atan2(dx, dy),
    SHAPE.bolt,
    [rgb[0], rgb[1], rgb[2], alpha],
  );
};

const strokePath = (
  push: PushFn,
  pts: Pt[],
  halfW: number,
  rgb: readonly [number, number, number],
  alpha: number,
) => {
  for (let i = 1; i < pts.length; i++)
    boltSeg(push, pts[i - 1], pts[i], halfW, rgb, alpha);
};

// Fractal-jagged polyline from A→B: each interior vertex is pushed off the
// straight line perpendicular by a tapered random amount (0 at the ends). `frame`
// buckets time so the whole path re-randomizes a few times per second.
const jaggedPath = (
  a: Pt,
  b: Pt,
  seed: number,
  frame: number,
  seg: number,
  amp: number,
): Pt[] => {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const pts: Pt[] = [a];
  for (let i = 1; i < seg; i++) {
    const f = i / seg;
    const taper = 1 - Math.abs(f - 0.5) * 2; // 0 at ends → 1 mid-span
    const j =
      (hash1(i * 12.9 + seed * 0.7 + frame) - 0.5) * amp * (taper + 0.2);
    pts.push([a[0] + dx * f + nx * j, a[1] + dy * f + ny * j]);
  }
  pts.push(b);
  return pts;
};

// A couple of short forked branches spitting off interior vertices, angled away
// from the main run and fading fast — the tell-tale fractal look of lightning.
const arcBranches = (
  push: PushFn,
  pts: Pt[],
  seed: number,
  frame: number,
  rgb: readonly [number, number, number],
  fade: number,
  cellPx: number,
) => {
  const n = pts.length;
  for (let k = 0; k < 2; k++) {
    const i = 1 + Math.floor(hash1(seed + k * 7.3 + frame) * (n - 2));
    const o = pts[i];
    const p = pts[i - 1];
    let dx = o[0] - p[0];
    let dy = o[1] - p[1];
    const l = Math.hypot(dx, dy) || 1;
    dx /= l;
    dy /= l;
    const ang = k === 0 ? 0.85 : -0.85; // fork ~50° off the main heading
    const fx = dx * Math.cos(ang) - dy * Math.sin(ang);
    const fy = dx * Math.sin(ang) + dy * Math.cos(ang);
    const bl = (5 + hash1(seed + k + frame) * 7) * cellPx;
    boltSeg(
      push,
      o,
      [o[0] + fx * bl, o[1] + fy * bl],
      0.7 * cellPx,
      rgb,
      0.45 * fade,
    );
  }
};

// Sparks off a struck node, with a white heart in soft light.
const ARC_HIT = 6; // cells the sparks reach
const arcImpact = (
  push: PushFn,
  [x, y]: Pt,
  cellPx: number,
  cellPy: number,
  rgb: readonly [number, number, number],
  seed: number,
  t: number,
) =>
  push(
    x,
    y,
    ARC_HIT * cellPx,
    ARC_HIT * cellPy,
    0,
    SHAPE.blast,
    [...rgb, 1],
    BLAST.counter * BLAST_SEEDS + (seed % BLAST_SEEDS) + t * 0.98,
  );

function drawArc(
  push: PushFn,
  burst: Burst,
  cellPx: number,
  cellPy: number,
  now: number,
) {
  const age = now - burst.start;
  const t = age / ARC_LIFE;
  if (t < 0 || t > 1) return;
  // Crackle: brightness flickers and the path re-strikes ~30×/s over the life.
  const frame = Math.floor(age / 32);
  const flick = 0.6 + 0.4 * hash1(frame + burst.start);
  const fade = (1 - t) * flick;
  const rgb = burst.rgb ?? [0.6, 0.8, 1];
  const a: Pt = [(burst.x + 0.5) * cellPx, (burst.y + 0.5) * cellPy];
  const b: Pt = [
    ((burst.x2 ?? burst.x) + 0.5) * cellPx,
    ((burst.y2 ?? burst.y) + 0.5) * cellPy,
  ];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const amp = Math.min(len * 0.16, 11 * cellPx);
  const pts = jaggedPath(a, b, burst.start, frame, 9, amp);
  strokePath(push, pts, 2.4 * cellPx, rgb, 0.26 * fade); // soft halo
  strokePath(push, pts, 0.85 * cellPx, rgb, fade); // bright core (shader whitens spine)
  arcBranches(push, pts, burst.start, frame, rgb, fade, cellPx);
  arcImpact(push, a, cellPx, cellPy, rgb, burst.id, t);
  arcImpact(push, b, cellPx, cellPy, rgb, burst.id + 1, t);
}

// Break: the elder sign opens from the ship to the edge of its blast. It is
// drawn with the floor, so it never hides a hull or a shot.
export const drawCastSigns = (
  push: PushFn,
  cellPx: number,
  cellPy: number,
  now: number,
  world: World,
): void => {
  for (const burst of world.bursts.items) {
    const t = (now - burst.start) / burstLife(burst);
    if (burst.kind !== BURST_SIGN || t < 0 || t >= 1) continue;
    const [r, g, b] = burst.rgb ?? [1, 0.8, 0.3];
    push(
      (burst.x + 0.5) * cellPx,
      (burst.y + 0.5) * cellPy,
      wardSize(BREAK_RADIUS, cellPx),
      wardSize(BREAK_RADIUS, cellPy),
      0,
      SHAPE.ward,
      [r, g, b, 1],
      WARD.cast + t,
    );
  }
};

const FLOOR_BURSTS: readonly number[] = [BURST_SIGN, BURST_RITE];

const ICHOR: Rgba = [0.62, 1.0, 0.2, 1];

// A horror does not explode, it bursts: a splash that spreads and rots (`ichor`
// in overlay.wgsl). No white flash: a dying boss tears several times a second,
// and that would strobe.
function drawGore(
  push: PushFn,
  burst: Burst,
  gore: number,
  cellPx: number,
  cellPy: number,
  now: number,
) {
  const t = (now - burst.start) / burstLife(burst);
  if (t < 0 || t >= 1) return;
  const cx = (burst.x + 0.5) * cellPx;
  const cy = (burst.y + 0.5) * cellPy;
  const reach = gore * 2.6 + 4;
  push(
    cx,
    cy,
    reach * cellPx,
    reach * cellPy,
    burst.id * 1.618,
    SHAPE.ichor,
    ICHOR,
    (burst.id % 32) + t * 0.98,
  );
}

// Animated blast FX at their sites.
export function drawBursts(
  push: PushFn,
  cellPx: number,
  cellPy: number,
  now: number,
  world: World,
) {
  for (const burst of world.bursts.items) {
    // drawCastSigns, drawRites and drawPilotFire own these.
    if (FLOOR_BURSTS.includes(burst.kind) || burst.look) continue;
    if (burst.kind === BURST_ARC) drawArc(push, burst, cellPx, cellPy, now);
    else if (burst.gore !== undefined)
      drawGore(push, burst, burst.gore, cellPx, cellPy, now);
    else drawBlast(push, burst, cellPx, cellPy, now, world);
  }
}
