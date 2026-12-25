// The reward layer reads two worlds and says what changed. These pin the cues,
// and what each one is allowed to do to time and to the screen.
import { beforeEach, expect, test } from "bun:test";
import type { Kv } from "~/drydock/env";
import { chainNote } from "~/runtime/audio";
import { initLoopState, stepSimulation } from "~/runtime/frame";
import { calloutFor, createJuice, WAVE_BEAT_MS } from "~/runtime/juice";
import { type Cue, readCues } from "~/runtime/rewards";
import { buildRunConfig } from "~/ui/arcade-lobby";
import { createCoach } from "~/ui/coach";
import { type Callout, createAnnouncer } from "~/ui/events";
import { createFeatLog, earnedFeats, FEATS } from "~/ui/feats";
import {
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
  type World,
} from "~/world";
import { DEFAULT_CONFIG, NOVA_FUEL_COST } from "~/world/tuning";
import { patchRun, patchWaves, runOf } from "./arcade-helpers";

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
    audio: { chime: (id) => chimes.push(id), cry: () => {} },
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
