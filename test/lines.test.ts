import { expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { CRIES } from "~/runtime/audio";
import {
  type Deed,
  MARKS,
  type Mark,
  type Need,
  NO_MEMORY,
  remember,
} from "~/runtime/marks";
import { readCues } from "~/runtime/rewards";
import { createVoice } from "~/runtime/voice";
import { RELAY_COMES, RELAY_PLAYS } from "~/runtime/wreck";
import { CHAPTERS } from "~/story/relay";
import { buildRunConfig } from "~/ui/arcade-lobby";
import { readBossHud, readCruise, readObjective } from "~/ui/hudState";
import {
  cellIn,
  clipOf,
  clipsOf,
  endingOf,
  givesWay,
  isFor,
  isIn,
  LINES,
  type LineId,
  lasts,
  lineFor,
  shown,
  type Told,
  UP_GENS,
} from "~/ui/lines";
import {
  ARCHETYPES,
  type Archetype,
  initArcadeWorld,
  type RunConfig,
  SCROLL_RATE,
  STAGE_FOUR,
  STAGE_ONE,
  STAGE_TWO,
  STAGES,
  type StageScript,
  type World,
} from "~/world";
import { TIDE_GENS } from "~/world/mini-boss";
import { BOSS_CLEAR_GENS, MOULT_GENS } from "~/world/tuning";
import { secondsOf } from "../scripts/lib/speakers";

const VOICE = "src/assets/audio/voice";
const IDS = Object.keys(LINES) as LineId[];
const MARK_IDS = Object.keys(MARKS) as Mark[];
/** A run that had all of this before its first line. */
const having = (needs: readonly Need[]): Told => ({
  ...NO_MEMORY,
  marks: Object.fromEntries(needs.map((m) => [m, null])),
  follows: needs.includes("follows"),
});
const needsOf = (id: LineId): readonly Need[] => LINES[id].needs;
/** Those of the stage mode. The story mode has a test of its own (relay). */
const DREAMT = IDS.filter((id) => !needsOf(id).includes("story"));
/** What is said to each pilot, whatever they do. Chapter 0 has a test of its own. */
const TOLD = DREAMT.filter((id) => {
  const { stage, when } = LINES[id];
  if (!STAGES.includes(stage)) return false;
  if (!isFor(id, "fighter")) return false;
  if (typeof when === "string") return when === "ending";
  return !("reply" in when);
});

const start = (stage: StageScript): World =>
  initArcadeWorld(5, buildRunConfig("fighter", "normal", "stage", stage));
const one = start(STAGE_ONE);
const two = start(STAGE_TWO);
const four = start(STAGE_FOUR);
const flown = (world: World, cells: number): World => ({
  ...world,
  scrollY: -cells,
});
const dying = (world: World, gens: number): World => ({
  ...world,
  boss: { dying: gens } as World["boss"],
});
/** The boss in one of its phases, some gens after it took it up. */
const fight = (world: World, phase: number, over: object): World => {
  const [ship] = world.ships.items;
  return {
    ...world,
    ships: { ...world.ships, items: [{ ...ship, id: 99, ...over }] },
    boss: { shipId: 99, phase, maxHp: 1 } as World["boss"],
  };
};
const path = (age: number) => ({ stagePath: { age } });

const upTo = (n: number, step = 10) =>
  Array.from({ length: Math.ceil(n / step) }, (_, i) => i * step);

/** Its mini-boss, as it comes up, takes its second form and goes down. */
const visitMini = (world: World): World[] => {
  const { flips = [], entries = [] } = world.config.run?.stage ?? {};
  const mini = [...flips, ...entries].find((e) => e.mini)?.mini;
  if (!mini) return [];
  const at = (kind: string, form: number) => (age: number) => {
    const w = fight(world, form, { form, stagePath: { kind, age } });
    return { ...w, boss: { ...w.boss, mini } as World["boss"] };
  };
  return [
    ...upTo(TIDE_GENS).map(at("rise", 0)),
    ...upTo(500).map(at("hover", 0)),
    ...upTo(MOULT_GENS).map(at("moult", 1)),
    ...upTo(500).map(at("hover", 1)),
    ...upTo(TIDE_GENS).map(at("sink", 1)),
  ];
};

/** A stage from its start to its clear, with a boss that takes its three forms. */
const visit = (stage: StageScript): World[] => {
  const world = start(stage);
  const last = (stage.boss?.phases.length ?? 0) - 1;
  const stop = stage.landing?.at ?? stage.length ?? 0;
  // One of the corridor comes at its cell, one of the halfway fight after it all.
  const mini = stage.entries.find((e) => e.mini)?.at ?? stop;
  const cruise = stage.cruise ?? 0;
  const before = upTo(stop).filter((c) => c < mini);
  return [
    ...upTo(cruise).map((c) => flown(world, c - cruise)),
    ...before.map((c) => flown(world, c)),
    ...(mini < stop ? visitMini(world) : []),
    ...upTo(stop)
      .slice(before.length)
      .map((c) => flown(world, c)),
    ...upTo(stage.landing?.gens ?? 0).map((landed) => ({
      ...flown(world, stop),
      landed,
    })),
    ...upTo((stage.length ?? 0) - stop).map((c) => ({
      ...flown(world, stop + c),
      landed: stage.landing?.gens,
    })),
    ...(mini < stop ? [] : visitMini(world)),
    ...upTo(200).map((g) => fight(world, 0, path(g))),
    ...upTo(MOULT_GENS).map((moult) =>
      fight(world, Math.ceil(last / 2), { form: 1, moult }),
    ),
    ...upTo(MOULT_GENS).map((moult) => fight(world, last, { form: 2, moult })),
    ...upTo(BOSS_CLEAR_GENS).map((g) => dying(world, g)),
  ];
};

const VISITS = STAGES.flatMap(visit);

/** The lines of all stages, as a run with these marks hears them. */
const heard = (told: Told): LineId[] => {
  const seen = new Set<LineId>();
  let last: LineId | null = null;
  for (const world of VISITS) {
    const line = lineFor(world, told);
    // Once another has come on, or nobody speaks, it does not come back.
    if (line && line !== last) expect([...seen]).not.toContain(line);
    last = line;
    if (!line) continue;
    seen.add(line);
    const boss = readBossHud(world, told)?.says;
    const cruise = readCruise(world, told);
    expect(boss ?? (cruise || readObjective(world, told)?.note)).toBe(
      shown(line),
    );
  }
  return [...seen, ...endingOf(false)];
};

test("each line comes on in its turn, and the HUD shows what is said", () => {
  const needy = (id?: LineId) => !!id && needsOf(id).some((n) => n !== "dream");
  expect(heard(having([]))).toEqual(TOLD.filter((id) => !needy(id)));
  // With all of it, a line gives its place to the one after it that needs some.
  expect(heard(having([...MARK_IDS, "follows"]))).toEqual(
    TOLD.filter((_, i) => !needy(TOLD[i + 1])),
  );
  for (const id of DREAMT.filter(needy))
    expect(heard(having(LINES[id].needs))).toContain(id);
});

test("each pilot has its own alone memos, and the others neither hear nor load them", () => {
  const alone = DREAMT.filter((id) => LINES[id].hull);
  expect(alone.map((id) => LINES[id].hull)).toEqual([
    ...ARCHETYPES,
    ...ARCHETYPES,
  ]);
  for (const hull of ARCHETYPES) {
    const run = buildRunConfig(hull, "normal", "stage", STAGE_TWO);
    const world = initArcadeWorld(5, run);
    const mine = alone.filter((id) => LINES[id].hull === hull);
    const up = upTo(2600).map((c) => lineFor(flown(world, c)));
    expect(alone.filter((id) => up.includes(id))).toEqual(mine);
    const clips = run.run ? clipsOf(run.run) : [];
    expect(clips.filter((c) => c.startsWith("trench-alone"))).toEqual(mine);
  }
});

test("mercy has three lines of its own, and one that needs the bones too", () => {
  const news = (...marks: Mark[]) =>
    heard(having(marks)).filter((id) => needsOf(id).includes("mercy"));
  const own: LineId[] = [
    "approach-boss-mercy",
    "approach-seraph-2-mercy",
    "core-squadron-mercy",
  ];
  expect(news("mercy")).toEqual(own);
  expect(news("bones")).toEqual([]);
  // Who disobeyed twice gets no praise before the boss says so.
  const all = ["bones", "mercy", "obeyed"] as const;
  expect(news(...all)).toEqual([
    ...own,
    "court-last-disobeyed",
    "court-mask-1-disobeyed",
  ]);
  expect(heard(having(all))).not.toContain("court-last-obeyed");
  expect(LINES["court-last-disobeyed"].text).toBe(LINES["court-last"].text);
});

test("an answer comes in its turn, and ends", () => {
  const quiet = { one: fight(one, 0, path(900)), two: flown(two, 500) };
  const told = (world: World, to: Deed, at: number | null, age: number) =>
    lineFor({ ...world, age }, { ...NO_MEMORY, reply: { to, at } });
  const said = (world: World, to: Deed, at: number | null = 0) => [
    ...new Set(upTo(900).map((age) => told(world, to, at, age))),
  ];
  expect(said(quiet.one, "heard")).toEqual([
    "approach-seraph-heard",
    "approach-lies",
    null,
  ]);
  expect(said(quiet.one, "again")).toEqual(["approach-seraph-again", null]);
  expect(said(quiet.two, "carried")).toEqual([
    "trench-dreamer-carried",
    "trench-steer",
    null,
  ]);
  // The note of the first base waits behind this one.
  expect(told(quiet.two, "carried", 0, 440)).toBeNull();
  expect(said(quiet.one, "heard", null)).toEqual([null]);
  expect(said(quiet.two, "heard")).toEqual([null]);
});

test("an answer breaks in after one sentence, and outlasts the line that it cuts", () => {
  const inForm = (form: number) => (gens: number) =>
    // A form after the first counts from the end of its change.
    fight(one, form, { form, ...path(gens + 45 - MOULT_GENS) });
  const breaks: [LineId, Deed, (gens: number) => World][] = [
    ["approach-seraph-2", "heard", inForm(1)],
    ["approach-seraph-3", "heard", inForm(2)],
    ["approach-seraph-3", "again", inForm(2)],
    ["trench-dreamer-0", "carried", (g) => flown(two, 290 + g * SCROLL_RATE)],
  ];
  for (const [line, to, after] of breaks) {
    const answers = IDS.map((id) => LINES[id]).filter(
      ({ when }) =>
        typeof when !== "string" && "reply" in when && when.reply === to,
    );
    expect(answers[0].by, line).toBe(LINES[line].by);
    const first = upTo(UP_GENS).find((g) => givesWay(after(g), line)) ?? 0;
    expect(first, line).toBeGreaterThan(90);
    const whole = answers.reduce((sum, { when }) => sum + lasts(when), 0);
    expect(first + whole, line).toBeGreaterThan(UP_GENS);
  }
  // No other line gives way, however long it is up.
  const cut = new Set<LineId>(breaks.map(([line]) => line));
  const whole = VISITS.flatMap((w) => IDS.filter((id) => givesWay(w, id)));
  expect(whole.filter((id) => !cut.has(id))).toEqual([]);
});

test("a mark never changes the words of the line that is up", () => {
  for (const world of VISITS)
    for (const mark of MARK_IDS) {
      const up = lineFor(world);
      expect(lineFor(world, { ...NO_MEMORY, marks: { [mark]: up } })).toBe(up);
    }
});

test("the voice says where to stand as the columns fill, and lies once", () => {
  const said = (STAGE_FOUR.landing?.orders ?? []).map(({ at, side }) => {
    const line = lineFor({ ...four, landed: at });
    const to =
      line &&
      shown(line)
        .match(/left|right/i)?.[0]
        .toLowerCase();
    return to ? (to === side ? "lie" : "truth") : "silence";
  });
  expect(said.join(" ")).toBe("truth truth truth lie silence silence");
});

test("only the boss speaks while it lives, and once in each form", () => {
  const last = (STAGE_TWO.boss?.phases.length ?? 0) - 1;
  const end = flown(two, 2300);
  const by = (phase: number, over: object) => {
    const line = lineFor(fight(end, phase, over));
    return line && LINES[line].by;
  };
  expect(by(0, path(0))).toBeNull(); // it cries first
  expect(by(0, path(100))).toBe("dreamer");
  expect(by(0, path(900))).toBeNull();
  // The last phase but one has the same form as the one before it, or a new one.
  expect(by(last, { form: 2, ...path(100) })).toBe("dreamer");
  expect(by(last, { form: 2, ...path(900) })).toBeNull();
});

test("the words of a form stay up when its first phase falls fast", () => {
  const end = flown(two, 2300);
  // The age of the stage goes on, and that of the phase starts again.
  const at = (age: number, phase: number, since: number): World => ({
    ...fight(end, phase, path(since)),
    age: 9000 + age,
  });
  const fast = [at(0, 0, 0), at(100, 0, 100), at(101, 1, 0), at(300, 1, 199)];
  let memory = NO_MEMORY;
  const said = fast.map((world, i) => {
    memory = i ? remember(memory, fast[i - 1], world) : memory;
    return lineFor(world, memory);
  });
  const words = "trench-dreamer-1";
  expect(said).toEqual([null, words, words, words]);
  const late = at(100 + UP_GENS, 1, UP_GENS);
  expect(lineFor(late, remember(memory, fast[3], late))).toBeNull();
});

test("the last order waits for the burst, and stays over a cleared stage", () => {
  const end = flown(one, 2290);
  const over = (winner: string): World => ({
    ...end,
    winner,
    run: end.run && { ...end.run, over: true },
  });
  expect(lineFor(dying(end, 100))).toBe("approach-seraph-4");
  expect(lineFor(dying(end, BOSS_CLEAR_GENS - 1))).toBe("approach-clear");
  expect(lineFor(over("cyan"))).toBe("approach-clear");
  expect(readObjective(over("cyan"))?.note).toBe(shown("approach-clear"));
  expect(lineFor(over("orange"))).toBeNull();
  expect(readObjective(over("orange"))).toBeNull();
});

test("the files, the lines and the bosses agree", () => {
  const files = (dir: string) =>
    readdirSync(`src/assets/audio/${dir}`).filter((f) => f.endsWith(".ogg"));
  const clips = IDS.flatMap((id) => ARCHETYPES.map((hull) => clipOf(id, hull)));
  expect(files("voice").sort()).toEqual(
    [...new Set(clips)].map((clip) => `${clip}.ogg`).sort(),
  );
  for (const id of CRIES) expect(files("sfx")).toContain(`cry-${id}.ogg`);
  expect(STAGES.map((s) => String(s.boss?.skin))).toEqual([...CRIES]);
});

/** Each clip is read once: on a busy machine the disk alone took seconds. */
const clipSeconds = new Map<string, number>();
const secondsIn = (clip: string): number => {
  const known = clipSeconds.get(clip);
  if (known !== undefined) return known;
  const seconds = secondsOf(`${VOICE}/${clip}.ogg`);
  clipSeconds.set(clip, seconds);
  return seconds;
};
/** Seconds of the clip of a line, for the slowest pilot. */
const longest = (id: LineId): number =>
  Math.max(...ARCHETYPES.map((hull) => secondsIn(clipOf(id, hull))));
const CELLS = 52 * SCROLL_RATE; // a second

/** The lines of the walk through a stage, and the cells that each one takes. */
const walked = (stage: StageScript, story: boolean) =>
  IDS.filter((id) => isIn(id, story)).flatMap((id) => {
    const at = cellIn(LINES[id], story);
    if (LINES[id].stage !== stage || at === null) return [];
    return [{ id, by: LINES[id].by, at, end: at + longest(id) * CELLS }];
  });

test("each text stays up for as long as its clip", () => {
  const short = IDS.filter((id) => longest(id) * 52 > lasts(LINES[id].when));
  expect(short).toEqual([]);
});

test("a boss has said its last words when the stage clears", () => {
  for (const id of IDS) {
    const { when, by } = LINES[id];
    if (typeof when === "string" || !("dying" in when) || by === "control")
      continue;
    const spoken = longest(id) - 0.4; // then the echo dies away
    expect(when.dying + spoken * 52, id).toBeLessThan(BOSS_CLEAR_GENS);
  }
});

test("no line is said over the next, and nothing comes in during a long memo", () => {
  const walks = STAGES.flatMap((stage) =>
    [false, true].map((story) => ({ stage, lines: walked(stage, story) })),
  );
  for (const { stage, lines } of walks) {
    for (const { id, by, at, end } of lines) {
      // Those of one moment take the place of each other.
      const next = lines.find((l) => l.at > at);
      expect(next?.at ?? Infinity, id).toBeGreaterThan(end);
      // A wave needs a second to come on screen. The first scouts only pass by.
      const comes = stage.entries.filter(
        (e) =>
          e.at > at && e.at < end - CELLS && (e.emitter || e.hull !== "scout"),
      );
      const long = LINES[id].text.split(" ").length > 10;
      if (by === "pilot" && long) expect(comes, id).toEqual([]);
    }
  }
});

test("the old recorder has ended before the new pilot is spoken to", () => {
  for (const { stage, recorder } of CHAPTERS) {
    if (!recorder) continue;
    const first = walked(stage, true).filter((l) => l.at > RELAY_COMES);
    const end = RELAY_COMES + RELAY_PLAYS + longest(recorder) * CELLS;
    expect(first[0].at, recorder).toBeGreaterThan(end);
  }
});

test("a boss cries as it comes, as it changes and as it dies", () => {
  const cries = (a: World, b: World) =>
    readCues(a, { ...b, age: a.age + 1 }, 0).flatMap((c) =>
      c.kind === "boss" ? [c.when] : [],
    );
  const ship = one.ships.items[0];
  const fought: World = { ...one, boss: { shipId: ship.id } as World["boss"] };
  const moult: World = {
    ...fought,
    ships: { ...one.ships, items: [{ ...ship, moult: 1 }] },
  };
  expect(cries(one, fought)).toEqual(["arrive"]);
  expect(cries(fought, fought)).toEqual([]);
  expect(cries(fought, moult)).toEqual(["change"]);
  expect(cries(moult, moult)).toEqual([]);
  expect(cries(fought, dying(one, 0))).toEqual(["death"]);
  expect(cries(dying(one, 0), dying(one, 1))).toEqual([]);
});

/** A voice on an audio clock that the test moves. Each clip takes 2 seconds. */
const listener = async (stage: StageScript) => {
  const asked: string[] = [];
  const starts: number[] = [];
  const ducks: number[] = [];
  const hushed: number[][] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string) => {
    asked.push(url.replace(/.*\/|\.ogg/g, ""));
    return new Response("x");
  }) as unknown as typeof fetch;
  const ctx = {
    currentTime: 0,
    decodeAudioData: async () => ({ duration: 2 }),
    createBufferSource: () => ({
      connect: (to: unknown) => to,
      start: (at: number) => starts.push(at),
    }),
    createGain: () => ({
      connect: () => {},
      gain: {
        setTargetAtTime: (...[to, at]: number[]) => hushed.push([to, at]),
      },
    }),
  };
  const duck = {
    gain: {
      setTargetAtTime: (v: number) => ducks.push(v),
      cancelScheduledValues: () => ducks.push(Number.NaN),
    },
  };
  const voice = createVoice(ctx as unknown as AudioContext, {} as GainNode, [
    { node: duck as unknown as GainNode, share: 0.45 },
  ]);
  let run = runOf(stage);
  const say = (at: number, line: LineId | null = null) => {
    ctx.currentTime = at;
    voice.hear({ line, run });
  };
  /** Another run, once its clips are there. Until then it says nothing. */
  const fly = async (next: RunConfig) => {
    run = next;
    say(ctx.currentTime, "approach-open");
    await Bun.sleep(1);
  };
  await fly(run);
  return {
    ...{ asked, starts, ducks, hushed, say, fly, voice },
    [Symbol.dispose]: () => {
      globalThis.fetch = realFetch;
    },
  };
};
const runOf = (stage: StageScript, hull: Archetype = "fighter"): RunConfig => {
  const { run } = buildRunConfig(hull, "normal", "stage", stage);
  if (!run) throw new Error("no run");
  return run;
};

test("a line is spoken once, never over another, and the music gives way", async () => {
  using it = await listener(STAGE_ONE);
  const { asked, starts, ducks, say, fly } = it;
  expect(asked).toEqual(clipsOf(runOf(STAGE_ONE)));
  say(1, "approach-open");
  say(1.1, "approach-open");
  say(2, "approach-bones"); // the first still speaks
  say(3.1, "approach-bones");
  say(9, "approach-open"); // a retry
  say(9);
  expect(starts).toEqual([1, 3.1]);
  // What was to come is off first, or the end of a cut reply would end this duck.
  expect(ducks).toEqual([Number.NaN, 0.45, 1, Number.NaN, 0.45, 1]);

  // Another pilot has their own memos, and the end is told to each run.
  await fly(runOf(STAGE_FOUR, "heavy"));
  expect(asked).toContain("court-memo-11-heavy");
  expect(asked).not.toContain("court-memo-11-fighter");
  say(21, "end-5");
  say(24, "end-5");
  await fly(runOf(STAGE_FOUR, "heavy"));
  say(30, "end-5");
  expect(starts).toEqual([1, 3.1, 21, 30]);
});

test("a reply breaks into a line but not into a reply, and a line into both", async () => {
  using it = await listener(STAGE_ONE);
  const { starts, hushed, say } = it;
  say(10, "approach-seraph-2");
  say(11, "approach-seraph-heard");
  say(12, "approach-lies");
  say(13, "approach-lies");
  say(14, "approach-seraph-4");
  say(15, "approach-clear");
  say(16, "approach-clear");
  expect(starts).toEqual([10, 11, 13, 14, 16]);
  expect(hushed).toEqual([
    [0, 11],
    [0, 14],
  ]);
});

test("a run from the start says all again, and a retry does not", async () => {
  using it = await listener(STAGE_ONE);
  const { starts, say, fly } = it;
  const run = runOf(STAGE_ONE);
  say(10, "approach-bones");
  await fly({ ...run, skipCruise: true });
  say(20, "approach-bones");
  expect(starts).toEqual([10]);
  await fly({ ...run });
  say(30, "approach-bones");
  expect(starts.at(-1)).toBe(30);
});

test("a boss that changes or dies does not wait for its last words", async () => {
  using it = await listener(STAGE_ONE);
  const { starts, hushed, say } = it;
  say(10, "approach-seraph-1");
  say(11, "approach-seraph-2");
  say(12, "approach-seraph-4");
  expect(starts).toEqual([10, 11, 12]);
  expect(hushed).toEqual([
    [0, 11],
    [0, 12],
  ]);
});

test("a clip that is asked for is said each time, and a line ends it", async () => {
  using it = await listener(STAGE_ONE);
  const { asked, starts, hushed, say, voice } = it;
  const loaded = asked.length;
  say(10, "approach-memo-1");
  await voice.recall("approach-memo-1-fighter"); // over the one who speaks
  await voice.recall("approach-memo-1-fighter");
  expect(asked).toHaveLength(loaded); // it is one of this run
  expect(starts).toEqual([10, 10, 10]);
  expect(hushed).toEqual([
    [0, 10],
    [0, 10],
  ]);
  // Another pilot said this one, in another stage.
  say(13);
  await voice.recall("court-memo-11-heavy");
  expect(asked.at(-1)).toBe("court-memo-11-heavy");
  say(14, "approach-bones");
  say(15, "approach-bones");
  expect(starts).toEqual([10, 10, 10, 13, 14]);
  expect(hushed.at(-1)).toEqual([0, 14]);
  // One that loads too long does not come over a line.
  const late = voice.recall("court-memo-11-heavy");
  say(17, "approach-memo-2");
  await late;
  expect(starts).toEqual([10, 10, 10, 13, 14, 17]);
});

test("who stops the voice hears nothing more, and the music comes back", async () => {
  using it = await listener(STAGE_ONE);
  const { starts, ducks, hushed, say, voice } = it;
  say(10);
  await voice.recall("court-memo-11-heavy");
  say(11);
  voice.stop();
  expect(hushed).toEqual([[0, 11]]);
  expect(ducks.slice(-2)).toEqual([Number.NaN, 1]);
  // A clip that still loads is not said, and nor is one that was replaced.
  const [first, second] = [
    voice.recall("court-memo-11-heavy"),
    voice.recall("court-memo-11-scout"),
  ];
  await Promise.all([first, second]);
  const third = voice.recall("court-memo-11-heavy");
  voice.stop();
  await third;
  expect(starts).toEqual([10, 11]);
  // With nobody to stop, the music stays as it is.
  say(15);
  await voice.recall("court-memo-11-heavy");
  say(20);
  const before = ducks.length;
  voice.stop();
  expect(ducks).toHaveLength(before);
});
