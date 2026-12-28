// The browser half of `bun run loudness`: plays the real audio graph into a
// buffer, as fast as it goes, from worlds that the real sim makes.
import { spare, weave } from "~/gallery/autopilot";
import { createAudio } from "~/runtime/audio";
import { initLoopState } from "~/runtime/frame";
import { createJuice } from "~/runtime/juice";
import { sceneFor } from "~/runtime/music";
import { buildRunConfig } from "~/ui/arcade-lobby";
import { lineFor } from "~/ui/lines";
import {
  BURST_ARC,
  BURST_COUNTER,
  BURST_DETONATION,
  BURST_EMP,
  BURST_EXPLOSION,
  BURST_IMPACT,
  BURST_MUZZLE,
  BURST_RITE,
  BURST_SHIELD,
  BURST_SIGN,
  type Burst,
  initArcadeWorld,
  STAGES,
  update,
  type World,
} from "~/world";

const SR = 48000;
const FPS = 60;
const TEMPO = 45;

type Audio = ReturnType<typeof createAudio>;
/** What the game looks like on frame `i`, or a call straight to the audio. */
type Scene = {
  readonly seconds: number;
  readonly step: (i: number, audio: Audio) => World | undefined;
};

const stage = (n: number): World =>
  initArcadeWorld(
    5,
    buildRunConfig("fighter", "normal", "stage", STAGES[n - 1]),
  );
const arena = (): World =>
  initArcadeWorld(5, buildRunConfig("fighter", "normal"));

const pilot = (w: World) =>
  w.ships.items.find((s) => s.id === w.controlledShipId);

/** Bursts that all start on the third frame of a quiet stage. */
const bursts = (...made: (Partial<Burst> & { kind: number })[]): Scene => {
  const w = { ...stage(1), age: 9 };
  const p = pilot(w) ?? { x: 0, y: 0 };
  const items = made.map((b, i) => ({
    x: p.x,
    y: p.y - 90,
    start: 0,
    variant: 0,
    ...b,
    id: w.bursts.nextId + i,
  }));
  const lit = { items, nextId: w.bursts.nextId + items.length };
  return { seconds: 3, step: (i) => (i < 3 ? w : { ...w, bursts: lit }) };
};
const ownShot = (): Scene => {
  const p = pilot(stage(1));
  return bursts({ kind: BURST_MUZZLE, x: p?.x, y: (p?.y ?? 0) - 5 });
};

const call = (seconds: number, does: (audio: Audio) => void): Scene => ({
  seconds,
  step: (i, audio) => {
    if (i === 3) does(audio);
    return undefined;
  },
});

/** One press of an ability, with the tank full. */
const press = (from: World, actionId: number): Scene => {
  const ships = from.ships.items.map((s) =>
    s.id === from.controlledShipId
      ? { ...s, fuel: 1000, mines: 3, level: 3 }
      : s,
  );
  const w = { ...from, age: 9, ships: { ...from.ships, items: ships } };
  const after = update({ kind: "action", actionId }, w);
  return { seconds: 3, step: (i) => (i < 3 ? w : after) };
};
const withNova = (w: World): World =>
  w.run ? { ...w, run: { ...w.run, augments: { nova: 1 } } } : w;
/** A foe in reach, for the missile to lock on. */
const withFoe = (w: World): World => {
  const p = pilot(w);
  if (!p) return w;
  const foe = { ...p, id: 9999, colorName: "orange", x: p.x, y: p.y - 60 };
  return { ...w, ships: { ...w.ships, items: [...w.ships.items, foe] } };
};

/** Real play at the pace of the game, from `start`. */
const play = (start: World, seconds: number, share?: number): Scene => {
  let world = start;
  let owed = 0;
  return {
    seconds,
    step: () => {
      owed += TEMPO / FPS;
      for (; owed >= 1; owed--)
        world = weave(share === undefined ? spare(world) : spare(world, share));
      return world;
    },
  };
};
const flown = (world: World, until: (w: World) => boolean, share = 1) => {
  let w = world;
  for (let i = 0; i < 30_000 && !until(w); i++) w = weave(spare(w, share));
  return w;
};
/** The last blow, then the whole death. */
const bossDies = (n: number): Scene => {
  const dead = flown(stage(n), (w) => w.boss?.dying !== undefined, 0.001);
  let world = dead;
  let owed = 0;
  const alive = {
    ...dead,
    boss: dead.boss && { ...dead.boss, dying: undefined },
  };
  return {
    seconds: 7,
    step: (i) => {
      if (i < 3) return alive;
      for (owed += TEMPO / FPS; owed >= 1; owed--)
        world = update({ kind: "tick", steps: 1, now: world.age * 16 }, world);
      return world;
    },
  };
};
/** A screen of shots and three foes in reach, then the elder sign. */
const breaks = (): Scene => {
  const w = withFoe({ ...stage(1), age: 9 });
  const p = pilot(w);
  const shot = {
    x: 0,
    y: 0,
    vx: 0,
    vy: 1,
    team: "orange",
    rgb: [1, 0, 0] as const,
    angle: 0,
    damage: 1,
    life: 99,
    owner: 9999,
    bounces: 0,
    kind: 0,
  };
  const items = Array.from({ length: 39 }, (_, i) => ({
    ...shot,
    id: 9000 + i,
    x: 20 + i * 11,
    y: (p?.y ?? 0) - 150,
  }));
  const before: World = {
    ...w,
    bullets: { items, nextId: 9100 },
    run: w.run && { ...w.run, breakCharge: 100 },
  };
  const after = update({ kind: "action", actionId: 9 }, before);
  return { seconds: 4, step: (i) => (i < 3 ? before : after) };
};

const takesPrize = (): Scene => {
  const w = { ...stage(1), age: 9 };
  const p = pilot(w) ?? { x: 0, y: 0 };
  const bubble = { id: 1, x: p.x, y: p.y, vx: 0, vy: 0, bob: 0, life: 99 };
  const pickups = { items: [{ ...bubble, kind: 0 as const }], nextId: 2 };
  return { seconds: 3, step: (i) => (i < 3 ? { ...w, pickups } : w) };
};

const CHIMES = [
  "kill",
  "graze",
  "tier",
  "chainLost",
  "wave",
  "fort",
  "gate",
  "called",
  "ally",
  "rank",
  "pickup",
  "ready",
  "lowHull",
  "life",
  "best",
  "feat",
  "focus",
  "confirm",
  "flute",
] as const;
const chimes = Object.fromEntries(
  CHIMES.map((id) => [
    `chime-${id}`,
    () => call(3, (a) => a.chime(id as Parameters<Audio["chime"]>[0], 4)),
  ]),
);
const cries = Object.fromEntries(
  (["seraph", "dreamer", "elder", "chaos"] as const).flatMap((boss) =>
    (["arrive", "death"] as const).map((when) => [
      `cry-${boss}-${when}`,
      () => call(5, (a) => a.cry(boss, when)),
    ]),
  ),
);

const SCENES: Record<string, () => Scene> = {
  gun: ownShot,
  spit: () => bursts({ kind: BURST_MUZZLE }),
  impact: () => bursts({ kind: BURST_IMPACT }),
  counter: () => bursts({ kind: BURST_COUNTER }),
  "kill-small": () => bursts({ kind: BURST_EXPLOSION, gore: 5 }),
  kill: () => bursts({ kind: BURST_EXPLOSION, gore: 9 }),
  "kill-big": () => bursts({ kind: BURST_EXPLOSION, gore: 20 }),
  blast: () => bursts({ kind: BURST_EXPLOSION }),
  detonation: () => bursts({ kind: BURST_DETONATION }),
  emp: () => bursts({ kind: BURST_EMP }),
  arc: () => bursts({ kind: BURST_ARC }),
  ward: () => bursts({ kind: BURST_SHIELD }),
  sign: () => bursts({ kind: BURST_SIGN }),
  rite: () => bursts({ kind: BURST_RITE }),
  // As far to a side as it goes: compare it with the one in the middle.
  "kill-left": () => bursts({ kind: BURST_EXPLOSION, gore: 9, x: -1e4 }),
  "eight-kills": () =>
    bursts(
      ...Array.from({ length: 8 }, () => ({ kind: BURST_EXPLOSION, gore: 9 })),
    ),
  "eight-mixed": () =>
    bursts(
      { kind: BURST_SIGN },
      { kind: BURST_RITE },
      ...Array.from({ length: 2 }, () => ({ kind: BURST_DETONATION })),
      ...Array.from({ length: 2 }, () => ({ kind: BURST_EXPLOSION, gore: 20 })),
      ...Array.from({ length: 2 }, () => ({ kind: BURST_EMP })),
    ),
  break: breaks,
  missile: () => press(withFoe(stage(1)), 3),
  mine: () => press(stage(1), 2),
  boost: () => press(stage(1), 4),
  shield: () => press(stage(1), 5),
  cloak: () => press(stage(1), 6),
  field: () => press(stage(1), 7),
  nova: () => press(withNova(arena()), 9),
  prize: takesPrize,
  "hurt-hull": () => call(3, (a) => a.hurt("hull")),
  "hurt-shield": () => call(3, (a) => a.hurt("shield")),
  ...chimes,
  ...cries,
  "death-1": () => bossDies(1),
  "death-4": () => bossDies(4),
  // Thirty busy seconds, and the arena with its waves.
  stage: () =>
    play(
      flown(stage(1), (w) => w.age > 700),
      30,
    ),
  arena: () =>
    play(
      flown(arena(), (w) => (w.run?.waves?.wave ?? 0) > 4),
      30,
    ),
  control: () => play(stage(1), 9),
};

export interface Job {
  readonly name: string;
  readonly levels?: Readonly<Record<string, number>>;
  readonly to: string;
}

/** Offline stands in for the speakers: the graph can not tell. */
const offline = (seconds: number) => {
  let ctx: OfflineAudioContext | undefined;
  class Offline extends OfflineAudioContext {
    constructor() {
      super(2, Math.ceil(SR * seconds), SR);
      ctx = this;
    }
    get state() {
      return "running" as AudioContextState;
    }
    resume() {
      return Promise.resolve();
    }
  }
  Object.assign(window, { AudioContext: Offline });
  return () => ctx as OfflineAudioContext;
};

/** Two renders of one job get the same noise. */
const seedNoise = () => {
  let seed = 12345;
  Math.random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
};

const settled = async () => {
  for (let quiet = 0; quiet < 4; quiet++) {
    const before = performance.getEntriesByType("resource").length;
    await new Promise((r) => setTimeout(r, 200));
    if (performance.getEntriesByType("resource").length !== before) quiet = 0;
  }
};

const director = (audio: Audio) => {
  const juice = createJuice({
    audio,
    pops: { show: () => {} },
    state: initLoopState(),
    announce: () => {},
    onFeat: () => {},
  });
  return (world: World | undefined, i: number) => {
    if (!world) return;
    const now = (i * 1000) / FPS;
    juice.frame(world, now, 0);
    audio.setScene(sceneFor(world, "match"));
    audio.frame(world, now);
    const { run } = world.config;
    if (run) audio.say({ line: lineFor(world), run });
  };
};

export const render = async ({ name, levels, to }: Job): Promise<void> => {
  const make = SCENES[name];
  if (!make) throw new Error(`${name}: not one of ${Object.keys(SCENES)}`);
  localStorage.clear();
  for (const [bus, v] of Object.entries(levels ?? {}))
    localStorage.setItem(`ganymede.vol.${bus}`, String(v));
  const { seconds, step } = make();
  const ctx = offline(seconds);
  seedNoise();
  const audio = createAudio();
  const show = director(audio);
  audio.resume();
  if (name === "stage" || name === "control") audio.setScene("stage-1");
  if (name === "arena") audio.setScene("arcade");
  await settled();
  for (let i = 1; i < seconds * FPS; i++) {
    const at = (Math.round((i * SR) / FPS / 128) * 128) / SR;
    OfflineAudioContext.prototype.suspend.call(ctx(), at).then(() => {
      show(step(i, audio), i);
      OfflineAudioContext.prototype.resume.call(ctx());
    });
  }
  const out = await ctx().startRendering();
  const pcm = new Float32Array(out.length * 2);
  pcm.set(out.getChannelData(0));
  pcm.set(out.getChannelData(1), out.length);
  await fetch(to, { method: "POST", body: pcm });
};

export const names = Object.keys(SCENES);
Object.assign(window, { render, names });
