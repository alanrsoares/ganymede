// The Piper of Azathoth, the mini-boss of the aisle in stage 4: the ring that
// sounds next is dark, it hurts only on its beat, and the light is safe.

import { afterEach, expect, test } from "bun:test";
import type { Seed } from "~/engine/rng";
import { spare } from "~/gallery/autopilot";
import { createOverlay } from "~/render/overlay";
import { FLOATS_PER_INSTANCE } from "~/render/overlay/frame";
import { SHAPE, SIGN } from "~/render/sprites";
import { type Cue, readCues } from "~/runtime/rewards";
import { overlayWGSL } from "~/shaders";
import { buildRunConfig } from "~/ui/arcade-lobby";
import { lineFor } from "~/ui/lines";
import {
  DEFAULT_GRID_H,
  DEFAULT_GRID_W,
  initArcadeWorld,
  type LightCycle,
  type MiniBossSpec,
  STAGES,
  setGridBounds,
  type World,
} from "~/world";
import { TIDE_GENS } from "~/world/mini-boss";
import {
  beatAt,
  beatsBy,
  DANCE,
  isIn,
  RING,
  type Song,
  songOf,
  soundsAt,
  TUNES,
} from "~/world/piper";
import { stageTravelled } from "~/world/stage";
import { tick } from "~/world/tick";
import { CORE_KIND } from "~/world/types";

afterEach(() => setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H));

const TEMPO = 52; // gens a second
const stageFour = STAGES[3];
const entry = stageFour.entries.find((e) => e.mini);
const mini = entry?.mini as MiniBossSpec;

const ticks = (w: World, n: number, steps = 1): World => {
  let out = w;
  for (let i = 0; i < n; i++) out = tick(out, steps, out.age * 16);
  return out;
};
const until = (w: World, there: (w: World) => boolean, steps = 1): World => {
  let out = w;
  for (let i = 0; !there(out); i++) {
    if (i > 5000) throw new Error("it never came");
    out = ticks(out, 1, steps);
  }
  return out;
};
const patch = (
  w: World,
  id: number | null | undefined,
  over: Partial<LightCycle>,
): World => ({
  ...w,
  ships: {
    ...w.ships,
    items: w.ships.items.map((s) => (s.id === id ? { ...s, ...over } : s)),
  },
});
const pilot = (w: World) =>
  w.ships.items.find((s) => s.id === w.controlledShipId) as LightCycle;
const body = (w: World) =>
  w.ships.items.find((s) => s.id === w.boss?.shipId) as LightCycle;
const dancers = (w: World) => w.ships.items.filter((s) => s.skin === "dancer");
const song = (w: World) => songOf(w) as Song;

/** The aisle with the Piper alone, and one formation after it. */
const flown = (over: Partial<MiniBossSpec> = {}): World => {
  const after = { ...stageFour.entries[0], at: 60, drop: undefined };
  const entries = [{ ...entry, at: 0, mini: { ...mini, ...over } }, after];
  const stage = { ...stageFour, entries, columns: [], structures: [] };
  const run = buildRunConfig("fighter", "normal", "stage", {
    ...stage,
  } as typeof stageFour);
  return until(initArcadeWorld(7 as Seed, run), (w) => Boolean(w.boss));
};
const playing = (form: 0 | 1): World =>
  until(form ? spare(flown(), 0.45) : flown(), (w) => songOf(w)?.form === form);

test("the picture has the rings where the sim has them", () => {
  const { from, wide, most } = RING;
  expect(overlayWGSL).toContain(`const SONG_FROM = ${from}.0;`);
  expect(overlayWGSL).toContain(`const SONG_WIDE = ${wide}.0;`);
  expect(overlayWGSL).toContain(`const SONG_MOST = ${most}.0;`);
});

test("two beats in a row are never the same ring, and none comes too soon", () => {
  for (const [form, { gaps, first }] of TUNES.entries()) {
    expect(first).toBeGreaterThan(TEMPO); // over a second for the first
    // Three flashes in a second are the limit.
    expect(Math.min(...gaps) / TEMPO).toBeGreaterThan(1 / 3 + 0.2);
    for (let n = 0; n < 24; n++) {
      expect(soundsAt(form, n)).not.toBe(soundsAt(form, n + 1));
      expect(beatsBy(form, beatAt(form, n))).toBe(n + 1);
      expect(beatsBy(form, beatAt(form, n) - 1)).toBe(n);
    }
  }
});

test("the window waits while it plays, and then the stage goes on", () => {
  const w = playing(0);
  expect(w.boss?.mini?.name).toBe("PIPER OF AZATHOTH");
  const at = stageTravelled(w);
  expect(stageTravelled(ticks(w, 200))).toBe(at);
  const gone = until(patch(w, w.boss?.shipId, { hp: 0.1 }), (w) => {
    const b = body(w);
    return !b || b.moult !== undefined || !w.boss;
  });
  expect(gone.boss).not.toBeNull(); // it changes first
});

test("a ring hurts on its beat, and only who stands in it", () => {
  const w = playing(0);
  const { from } = song(w);
  const beat = beatAt(0, 0);
  const lost = (ring: number): readonly number[] => {
    const y = from.y + RING.from + (ring + 0.5) * RING.wide;
    const stand = { x: from.x, y, vx: 0, vy: 0, invulnTime: 0, shield: 0 };
    const age = body(w).stagePath?.age ?? 0;
    const before = ticks(patch(w, w.controlledShipId, stand), beat - age - 1);
    const held = patch(before, w.controlledShipId, stand);
    const on = ticks(held, 1);
    return [pilot(w).maxHp - pilot(before).hp, pilot(held).hp - pilot(on).hp];
  };
  const struck = soundsAt(0, 0) || 3; // near enough to stand in the window
  expect(lost(struck)[0]).toBeLessThan(0.5);
  expect(lost(struck)[1]).toBeGreaterThan(0);
  expect(lost(struck + 1)[1]).toBeLessThan(0.5);
  expect(lost(struck + 2)[1]).toBeLessThan(0.5);
});

test("the edge of a dark ring is safe, and so are its feet", () => {
  const from = { x: 0, y: 0 };
  const at = (r: number) => isIn(from, { x: 0, y: r }, 0);
  expect(at(RING.from - 5)).toBe(false);
  expect(at(RING.from + 1)).toBe(false);
  expect(at(RING.from + RING.wide / 2)).toBe(true);
  expect(at(RING.from + RING.wide * 1.5)).toBe(false);
  expect(at(RING.from + RING.wide * 3.5)).toBe(true);
});

test("its dancers come on the first beat and move only when the note does", () => {
  const w = until(playing(0), (w) => dancers(w).length > 0);
  expect(dancers(w)).toHaveLength(DANCE.most);
  const places = (w: World) =>
    dancers(w).map(({ x, y }) => [Math.round(x), Math.round(y)]);
  const rested = until(w, (w) => song(w).since === DANCE.hop + 2);
  const later = ticks(rested, 20);
  expect(places(later)).toEqual(places(rested));
  expect(places(ticks(later, 40))).not.toEqual(places(later));
});

/** The signs that the screen shows for its rings. */
const rings = (world: World, still = false) => {
  const look = { cellPx: 1, now: 500, world, showHp: false, detail: 1 };
  const f = createOverlay(still).build(look);
  return Array.from({ length: f.count }, (_, i) =>
    f.instances.subarray(
      i * FLOATS_PER_INSTANCE,
      (i + 1) * FLOATS_PER_INSTANCE,
    ),
  ).filter((r) => r[5] === SHAPE.sign && Math.floor(r[6]) === SIGN.song);
};

test("the screen shows which ring is next, and nothing moves for a still eye", () => {
  const w = ticks(playing(0), 30);
  expect(rings(w)).toHaveLength(1);
  expect(rings(w)[0][6] % 1).toBeLessThan(0.5);
  expect(rings(w, true)[0][6] % 1).toBeGreaterThanOrEqual(0.5);
});

const notesOf = (cues: readonly Cue[]): number[] =>
  cues.flatMap((c) => (c.kind === "flute" ? [c.note] : []));

test("the flute sounds once on each beat, with other notes when it is broken", () => {
  const notes = (form: 0 | 1): number[] => {
    let w = playing(form);
    const out: number[] = [];
    while (out.length < 4) {
      const next = ticks(w, 1);
      out.push(...notesOf(readCues(w, next, 0)));
      w = form ? spare(next, 0.45) : next;
    }
    return out;
  };
  expect(notes(0)).toEqual([0, 1, 2, 0]);
  expect(notes(1)).toEqual([3, 4, 5, 3]);
});

test("the voice speaks as it comes, and nothing sounds while it changes", () => {
  expect(lineFor(flown())).toBe("court-piper");
  const torn = until(
    spare(playing(0), 0.45),
    (w) => body(w).moult !== undefined,
  );
  expect(songOf(torn)).toBeNull();
  expect(rings(torn)).toHaveLength(0);
});

test("it falls, and pays the core of the formation that it replaced", () => {
  const cores = (w: World) =>
    w.pickups.items.filter((p) => p.kind === CORE_KIND).length;
  let w = spare(playing(1), 0.002);
  const { x, y } = body(w);
  w = patch(w, w.controlledShipId, { x, y: y + 80, invulnTime: 900 });
  const over = until(w, (w) => cores(w) > 0);
  expect(cores(over)).toBe(1);
  expect(over.stageDrops).toHaveLength(0);
});

test("it leaves after its time, and the core is still owed", () => {
  const w = until(flown({ stay: 200 }), (w) => {
    return body(w)?.stagePath?.kind === "sink";
  });
  const gone = until(ticks(w, TIDE_GENS), (w) => !w.boss);
  const paid = gone.pickups.items.some((p) => p.kind === CORE_KIND);
  expect(paid || gone.stageDrops.some((d) => d.kind === CORE_KIND)).toBe(true);
  expect(dancers(gone)).toHaveLength(0);
});

test("a slow screen misses no beat", () => {
  const beats = (steps: number): number[] => {
    let w = playing(0);
    const out: number[] = [];
    while (out.length < 5) {
      const next = ticks(w, 1, steps);
      if (song(next).next > song(w).next) out.push(song(next).next);
      w = next;
    }
    return out;
  };
  expect(beats(5)).toEqual(beats(1));
});
