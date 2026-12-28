// The reward layer reads two worlds and says what changed. These pin the cues,
// and what each one is allowed to do to time and to the screen.
import { beforeEach, expect, test } from "bun:test";
import type { Kv } from "~/drydock/env";
import { chainNote } from "~/runtime/audio";
import { readDeeds } from "~/runtime/deeds";
import { initLoopState, stepSimulation } from "~/runtime/frame";
import { calloutFor, createJuice, WAVE_BEAT_MS } from "~/runtime/juice";
import { type Cue, readCues } from "~/runtime/rewards";
import { buildRunConfig } from "~/ui/arcade-lobby";
import { createCoach } from "~/ui/coach";
import { type Callout, createAnnouncer, createFeatQueue } from "~/ui/events";
import { createFeatLog, earnedFeats, FEATS, type Feat } from "~/ui/feats";
import {
  matchWinner,
  readCockpit,
  readObjective,
  readRunHud,
  readTeams,
} from "~/ui/hudState";
import { signal } from "~/ui/signal";
import {
  BURST_EXPLOSION,
  initArcadeWorld,
  initWorld,
  STAGES,
  TEAMS,
  type World,
} from "~/world";
import {
  BREAK_MAX_CHARGE,
  DEFAULT_CONFIG,
  LOW_HULL,
  NOVA_FUEL_COST,
} from "~/world/tuning";
import { CORE_KIND, type LightCycle, type RunState } from "~/world/types";
import { patchRun, patchWaves, runOf } from "./arcade-helpers";

const SILENT = {
  chime: () => {},
  cry: () => {},
  hurt: () => {},
  grow: () => {},
};

const memory = (): Kv => {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
};

let w: World;
beforeEach(() => {
  w = initArcadeWorld(7, buildRunConfig("fighter", "normal"));
});

const later = (world: World): World => ({ ...world, age: world.age + 1 });
const kinds = (cues: readonly Cue[]) => cues.map((c) => c.kind);

test("a still frame and a fresh run make no cue", () => {
  expect(readCues(w, w, 0)).toEqual([]);
  expect(readCues(w, later(w), 0)).toEqual([]);
  const old = patchRun({ ...w, age: 900 }, { kills: 30, chain: 12 });
  expect(readCues(old, w, 0)).toEqual([]);
});

test("a chain kill sounds, pays at its spot and names a new multiplier", () => {
  const before = patchRun(w, { kills: 3, chain: 3 });
  const burst = {
    id: before.bursts.nextId,
    x: 40,
    y: 50,
    age: 0,
    color: [1, 1, 1] as const,
    kind: BURST_EXPLOSION,
    points: 200,
  };
  const after = later({
    ...patchRun(before, { kills: 4, chain: 4 }),
    bursts: { items: [burst as never], nextId: burst.id + 1 },
  });
  const cues = readCues(before, after, 0);
  expect(kinds(cues)).toEqual(["points", "kill", "tier"]);
  expect(cues[0]).toMatchObject({ x: 40, y: 50, points: 200, mult: 2 });
  // The burst lives on for some frames, but it paid once.
  expect(kinds(readCues(after, later(after), 0))).toEqual([]);
});

test("a dropped chain is only news once it was worth something", () => {
  const drop = (chain: number) =>
    kinds(
      readCues(patchRun(w, { chain }), later(patchRun(w, { chain: 0 })), 0),
    );
  expect(drop(2)).toEqual([]);
  expect(drop(9)).toEqual(["chainLost"]);
});

test("a cleared wave, a lost life and a beaten best each make their cue", () => {
  const next = later(patchWaves(w, { wave: 2 }));
  expect(readCues(w, next, 0)).toContainEqual({
    kind: "wave",
    wave: 1,
    points: 200,
  });
  const hurt = later(
    patchRun(w, { lives: runOf(w).lives - 1, playerLevel: 1 }),
  );
  expect(kinds(readCues(w, hurt, 0))).toEqual(["life"]);
  const team = w.config.run?.playerTeam ?? "";
  const at = (n: number): World => ({ ...w, score: { ...w.score, [team]: n } });
  expect(kinds(readCues(at(900), later(at(1100)), 1000))).toEqual(["best"]);
  expect(readCues(at(1100), later(at(1200)), 1000)).toEqual([]);
  expect(readCues(at(0), later(at(100)), 0)).toEqual([]); // nothing to beat
});

test("a cleared wave slows time and holds its offer back for the beat", () => {
  const state = initLoopState();
  const chimes: string[] = [];
  const juice = createJuice({
    audio: { ...SILENT, chime: (id) => chimes.push(id) },
    pops: { show: () => {} },
    state,
    announce: () => {},
    onFeat: () => {},
  });
  juice.frame(w, 1000, 0);
  juice.frame(later(patchWaves(w, { wave: 2 })), 1016, 0);
  expect(chimes).toContain("wave");
  expect(state.offerAt).toBe(1016 + WAVE_BEAT_MS);
  const passed: number[] = [];
  const step = (now: number) =>
    stepSimulation(
      (dt) => {
        passed.push(dt);
        return 0;
      },
      () => {},
      0.1,
      now,
      0,
      state,
    );
  step(1100);
  step(state.offerAt);
  expect(passed[0]).toBeLessThan(0.05);
  expect(passed[1]).toBe(0.1);
});

const pilotWith = (world: World, patch: Partial<LightCycle>): World => ({
  ...world,
  ships: {
    ...world.ships,
    items: world.ships.items.map((s) =>
      s.id === world.controlledShipId ? { ...s, ...patch } : s,
    ),
  },
});

test("a hit on the pilot sounds, and says which layer took it", () => {
  const full = pilotWith(w, { hp: 100, maxHp: 100, shield: 20, maxShield: 20 });
  const cues = (from: World, patch: Partial<LightCycle>) =>
    readCues(from, later(pilotWith(from, patch)), 0);
  expect(cues(full, { shield: 12 })).toEqual([
    { kind: "hurt", part: "shield" },
  ]);
  expect(cues(full, { shield: 0, hp: 90 })).toEqual([
    { kind: "hurt", part: "hull" },
  ]);
  // The warning comes once, as the hull falls past the line.
  const low = pilotWith(full, { hp: LOW_HULL });
  expect(kinds(cues(full, { hp: LOW_HULL }))).toEqual(["hurt", "lowHull"]);
  expect(kinds(cues(low, { hp: 5 }))).toEqual(["hurt"]);
  expect(cues(low, { hp: 100 })).toEqual([]);
  // The next ship of a lost pilot starts with less than the last one had.
  const respawned = pilotWith(full, { id: 999, hp: 10 });
  expect(
    readCues(full, later({ ...respawned, controlledShipId: 999 }), 0),
  ).toEqual([]);
});

test("a beam that hits on every step does not sound on every step", () => {
  const parts: string[] = [];
  const juice = createJuice({
    audio: { ...SILENT, hurt: (p) => parts.push(p) },
    pops: { show: () => {} },
    state: initLoopState(),
    announce: () => {},
    onFeat: () => {},
  });
  let world = pilotWith(w, { hp: 100, maxHp: 100 });
  for (let i = 0; i < 60; i++) {
    juice.frame(world, 1000 + i * 16, 0);
    world = later(pilotWith(world, { hp: 99 - i }));
  }
  expect(parts.length).toBeGreaterThan(4);
  expect(parts.length).toBeLessThan(8);
});

test("a core that grows the gun, and a path, are one event each", () => {
  const run = (patch: Partial<RunState>): World => patchRun(w, patch);
  const pilot = w.ships.items.find((s) => s.id === w.controlledShipId);
  if (!pilot) throw new Error("a run has a pilot");
  const core = { id: 9999, vx: 0, vy: 0, bob: 0, kind: CORE_KIND };
  const near = (world: World): World => ({
    ...world,
    pickups: { items: [{ ...core, x: pilot.x, y: pilot.y }], nextId: 10_000 },
  });
  const heard: string[] = [];
  const state = initLoopState();
  const juice = createJuice({
    audio: {
      ...SILENT,
      chime: (id) => heard.push(id),
      grow: (part) => heard.push(part),
    },
    pops: { show: (_x, _y, text) => heard.push(text) },
    state,
    announce: ({ text }) => heard.push(text),
    onFeat: () => {},
  });
  const from = near(run({ weapon: 3 }));
  const grown = later({ ...run({ weapon: 4 }), pickups: w.pickups });
  juice.frame(from, 1000, 0);
  juice.frame(grown, 1016, 0);
  expect(heard).toEqual(["gun", "You are growing"]);
  expect(state.slowUntil).toBeGreaterThan(1016);
  expect(readDeeds(from, grown)).toEqual([]);
  juice.frame(later(patchRun(grown, { path: "cage" })), 9000, 0);
  expect(heard.slice(2)).toEqual(["form", "The Cage"]);
  // A gun that is full takes a core like any other bubble.
  const full = near(run({ weapon: 5 }));
  const taken = later({ ...full, pickups: w.pickups });
  expect(kinds(readCues(full, taken, 0))).toEqual(["pickup"]);
  expect(readDeeds(full, taken)).toEqual(["prize"]);
});

test("Break calls once, as it fills", () => {
  const at = (breakCharge: number) => patchRun(w, { breakCharge });
  const full = at(BREAK_MAX_CHARGE);
  expect(kinds(readCues(at(96), later(full), 0))).toEqual(["ready"]);
  expect(readCues(full, later(full), 0)).toEqual([]);
  expect(readCues(full, later(at(0)), 0)).toEqual([]);
});

test("Nova calls once, as the tank can pay for it again", () => {
  /** The calls of a run whose full tank falls to these shares of the cost. */
  const calls = (nova: number, shares: readonly number[]) => {
    const chimes: string[] = [];
    const juice = createJuice({
      audio: { ...SILENT, chime: (id) => chimes.push(id) },
      pops: { show: () => {} },
      state: initLoopState(),
      announce: () => {},
      onFeat: () => {},
    });
    [4, ...shares].forEach((share, i) => {
      const fuel = NOVA_FUEL_COST * share;
      const armed = patchRun(w, { augments: nova ? { nova } : {} });
      juice.frame({ ...pilotWith(armed, { fuel }), age: i }, i * 16, 0);
    });
    return chimes.filter((id) => id === "ready").length;
  };
  expect(calls(1, [0.5, 0.9, 1])).toBe(1);
  expect(calls(0, [0.5, 0.9, 1])).toBe(0);
  expect(calls(1, [0.5, 1, 0.98, 1.02, 0.9, 1.1, 0.98, 1])).toBe(1);
  expect(calls(1, [0.5, 1, 0.2, 1.4])).toBe(2);
  expect(calls(1, [1.9, 0.9, 1])).toBe(1); // a blast that ends near the line
  expect(calls(1, [3.9, 4])).toBe(0);
});

test("a lighter line never cuts a heavier one", () => {
  const slot = signal<Callout | null>(null);
  const say = createAnnouncer(slot);
  const wave = calloutFor({ kind: "wave", wave: 3, points: 600 });
  const tier = calloutFor({ kind: "tier", mult: 3 });
  if (!wave || !tier) throw new Error("both cues earn a line");
  say(wave, 0);
  say(tier, 200);
  expect(slot.val?.text).toBe("Wave 3 clear");
  say(tier, 5000);
  expect(slot.val?.text).toBe("×3");
});

test("each kill of a chain sounds higher, and the climb stops", () => {
  const notes = Array.from({ length: 20 }, (_, i) => chainNote(i + 1));
  for (let i = 1; i < 15; i++) expect(notes[i]).toBeGreaterThan(notes[i - 1]);
  expect(notes[19]).toBe(notes[14]);
});

test("a boss is named as it comes, by what it is as it changes, never dead", () => {
  const lines = STAGES.map((stage) => {
    const start = initArcadeWorld(
      5,
      buildRunConfig("fighter", "normal", "stage", stage),
    );
    const [ship] = start.ships.items;
    const boss = { shipId: ship.id, name: stage.boss?.name };
    const at = (patch: Partial<LightCycle>, dying?: number): World => ({
      ...start,
      boss: { ...boss, dying } as World["boss"],
      ships: { ...start.ships, items: [{ ...ship, ...patch }] },
    });
    const line = (from: World, to: World) => {
      const cue = readCues(from, later(to), 0).find((c) => c.kind === "boss");
      if (!cue) throw new Error("no cue");
      return calloutFor(cue)?.text;
    };
    return [
      line(start, at({ form: 0 })),
      line(at({ form: 0 }), at({ form: 1, moult: 0 })),
      line(at({ form: 1 }), at({ form: 2, moult: 0 })),
      line(at({ form: 2 }), at({ form: 2 }, 0)),
    ];
  });
  expect(lines).toEqual([
    ["VALKYRIE-01", "The Seraph", "The Seraph", undefined],
    ["HYPERION-02", "The Dreamer", "The Dreamer", undefined],
    ["NEMESIS-03", "The Elder", "The Elder", undefined],
    ["CONTROL", "Nyarlathotep", "Nyarlathotep", undefined],
  ]);
});

test("a feat is earned once and outlives the session", () => {
  const storage = memory();
  const log = createFeatLog(storage);
  expect(log.check(w)).toEqual([]);
  const killed = patchRun(w, { kills: 1 });
  expect(log.check(killed).map((f) => f.id)).toEqual(["offering"]);
  expect(log.check(killed)).toEqual([]);
  expect(createFeatLog(storage).check(killed)).toEqual([]);
  storage.setItem("ganymede.feats.v1", "{broken");
  expect(earnedFeats(storage).size).toBe(0);
  expect(new Set(FEATS.map((f) => f.id)).size).toBe(FEATS.length);
});

test("a page takes the feats that nobody has read yet", () => {
  const slot = signal<Feat | null>(null);
  const { push, take } = createFeatQueue(slot);
  push(FEATS[0]);
  expect(slot.val).toBe(FEATS[0]);
  push(FEATS[1]);
  expect(take()).toEqual([FEATS[0], FEATS[1]]);
  expect(slot.val).toBeNull();
  expect(take()).toEqual([]);
  push(FEATS[2]);
  expect(slot.val).toBe(FEATS[2]);
});

test("the coach waits for the pilot, then never comes back", () => {
  const storage = memory();
  const coach = createCoach(storage);
  const idle = () => coach(w, "keys");
  for (let i = 0; i < 500; i++) idle();
  expect(idle()).toContain("WASD");
  expect(coach(w, "touch")).toContain("left stick");
  const busy = {
    ...w,
    controlKeys: { ...w.controlKeys, up: true, space: true },
  };
  for (let i = 0; i < 2000; i++) coach(busy, "keys");
  expect(coach(busy, "keys")).toBe("");
  expect(createCoach(storage)(w, "keys")).toBe("");
});

test("the coach sees a stick steer", () => {
  const coach = createCoach(memory());
  const pad = { ...w, controlKeys: { ...w.controlKeys, sx: 0, sy: -0.4 } };
  expect(coach(pad, "xbox")).toContain("Steer");
  for (let i = 0; i < 40; i++) coach(pad, "xbox");
  expect(coach(pad, "xbox")).toContain("fire");
});

test("the cockpit shows the gun and the path in a stage only", () => {
  const stage = initArcadeWorld(
    w.seed,
    buildRunConfig("heavy", "normal", "stage"),
  );
  expect(readCockpit(stage)).toMatchObject({ gun: 1, path: "" });
  const grown = patchRun(stage, { weapon: 4, path: "reef" });
  expect(readCockpit(grown)).toMatchObject({ gun: 4, path: "The Reef" });
  expect(readCockpit(w)?.gun).toBeNull();
});

test("the cockpit reads the pilot, and the special only once it exists", () => {
  const pilot = (fuel: number, nova: number) => {
    const ships = w.ships.items.map((s) =>
      s.id === w.controlledShipId ? { ...s, fuel, maxFuel: 1000, hp: 0.01 } : s,
    );
    return readCockpit(
      patchRun(
        { ...w, ships: { ...w.ships, items: ships } },
        { augments: nova ? { nova } : {} },
      ),
    );
  };
  expect(pilot(500, 0)).toMatchObject({ hull: 1, fuel: 50, special: null });
  expect(pilot(NOVA_FUEL_COST / 2, 1)?.special).toEqual({
    name: "Nova",
    charge: 50,
  });
  // Dry: missile, boost, shield, cloak and field all cost more than this.
  expect(pilot(10, 0)?.abilities.slice(1)).not.toContain("ready");
});

test("a run shows a score, an autobattle shows its sides", () => {
  expect(readRunHud(w, 500)).toMatchObject({ best: 500, mult: 1 });
  expect(readTeams(w)).toBeNull();
  expect(readObjective(w)?.title).toBe("Wave 1");
  const battle = initWorld(7, { ...DEFAULT_CONFIG, teams: 3 });
  expect(readRunHud(battle, 0)).toBeNull();
  expect(readTeams(battle)).toHaveLength(3);
  expect(readObjective(battle)?.note).toContain("Reinforcements");
});

test("a fleet is out when it can get no more ships, and the last one wins", () => {
  const start = initWorld(7, { ...DEFAULT_CONFIG, teams: 2 });
  const [us, them] = TEAMS.map((t) => t.name);
  const alone: World = {
    ...start,
    ships: {
      ...start.ships,
      items: start.ships.items.filter((s) => s.colorName === us),
    },
  };
  const outs = (at: World) => readTeams(at)?.map((t) => t.out);
  expect(outs(alone)).toEqual([false, false]);
  expect(matchWinner(alone)).toBeNull();

  const razed = { ...alone, baseHp: { ...alone.baseHp, [them]: 0 } };
  expect(outs(razed)).toEqual([false, true]);
  expect(matchWinner(razed)).toBe(us);
  const none = { ...razed, baseHp: {}, ships: { ...alone.ships, items: [] } };
  expect(matchWinner(none)).toBe("draw");
  expect(outs({ ...alone, age: alone.config.reinforceGens })).toEqual([
    false,
    true,
  ]);
  const endless = { ...razed.config, format: "endless" } as const;
  expect(matchWinner({ ...razed, config: endless })).toBeNull();
});
