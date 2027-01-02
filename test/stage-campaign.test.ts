// A stage run is one run through the whole roster: a clear hands the pilot to
// the next stage with what they earned, and only the end of the run is banked.

import { afterEach, expect, test } from "bun:test";
import { type Kv, kv } from "~/drydock/env";
import {
  createStarters,
  EPILOGUE_LINE_MS,
  givePath,
  goDown,
  handleArcadeEnd,
  initLoopState,
  type Sim,
  skipLine,
  stepWait,
} from "~/runtime/frame";
import { type Memory, NO_MEMORY, remember } from "~/runtime/marks";
import { createRecorder, playBack } from "~/runtime/replay";
import { clearedStage, closeRun } from "~/runtime/report";
import { loadRun, type SavedRun, saveRun } from "~/runtime/savedRun";
import { buildRunConfig } from "~/ui/arcade-lobby";
import { runScore } from "~/ui/highscores";
import { endingOf } from "~/ui/lines";
import { signal } from "~/ui/signal";
import type { Ui } from "~/ui/ui";
import {
  DEFAULT_GRID_H,
  DEFAULT_GRID_W,
  initArcadeWorld,
  type Msg,
  nextStage,
  type PathId,
  pathsOf,
  STAGE_FOUR,
  STAGE_ONE,
  STAGE_THREE,
  STAGE_TWO,
  type StageScript,
  setGridBounds,
  stageRank,
  update,
  type World,
} from "~/world";
import { breathAge } from "~/world/breath";
import { tick } from "~/world/tick";
import { DEFAULT_CONFIG } from "~/world/tuning";
import { patchRun, runOf } from "./arcade-helpers";

afterEach(() => {
  setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H);
});

const cleared = (stage: StageScript): World => {
  const w = initArcadeWorld(
    7,
    buildRunConfig("heavy", "normal", "stage", stage),
  );
  return patchRun(
    { ...w, winner: "cyan", scrollY: -2000, score: { ...w.score, cyan: 4200 } },
    {
      over: true,
      lives: 2,
      kills: 31,
      playerLevel: 4,
      breakCharge: 40,
      maxChain: 9,
      augments: { hull: 2 },
    },
  );
};

test("a clear flies on with the run intact and the field fresh", () => {
  const next = update({ kind: "nextStage" }, cleared(STAGE_ONE));
  expect(next.config.run?.stage).toBe(STAGE_TWO);
  expect(next.winner).toBeNull();
  expect(next.scrollY).toBe(STAGE_TWO.cruise ?? 0);
  expect(next.score.cyan).toBe(4200);
  expect(runOf(next)).toMatchObject({
    over: false,
    lives: 2,
    kills: 31,
    breakCharge: 40,
    augments: { hull: 2 },
  });
  expect(next.ships.items).toHaveLength(1);
  const [me] = next.ships.items;
  expect(me.id).toBe(next.controlledShipId as number);
  expect(me).toMatchObject({ archetype: "heavy", level: 4 });
  // The hull augment is baked into the new ship, not only listed on the run.
  const bare = update(
    { kind: "nextStage" },
    patchRun(cleared(STAGE_ONE), { augments: {} }),
  );
  expect(me.maxHp).toBeGreaterThan(bare.ships.items[0].maxHp);
  // The stage really flies: its script musters and no life is burned.
  let flown = next;
  const cruiseGens = Math.ceil((STAGE_TWO.cruise ?? 0) / 0.4);
  for (let i = 0; i < cruiseGens + 200; i++) flown = tick(flown, 1, i * 16);
  expect(flown.stageCursor).toBeGreaterThan(0);
  expect(runOf(flown).lives).toBe(2);
});

test("a level gained under the clear banner carries to the next stage", () => {
  const w = cleared(STAGE_ONE);
  const promoted: World = {
    ...w,
    ships: {
      ...w.ships,
      items: w.ships.items.map((s) =>
        s.id === w.controlledShipId ? { ...s, level: 5 } : s,
      ),
    },
  };
  const next = update({ kind: "nextStage" }, promoted);
  expect(next.ships.items[0].level).toBe(5);
  expect(runOf(next).playerLevel).toBe(5);
});

test("a clear survives the ticks that run under its banner", () => {
  let w = cleared(STAGE_ONE);
  for (let i = 0; i < 200; i++) w = tick(w, 1, i * 16);
  expect(w.winner).toBe("cyan");
  expect(nextStage(w)).toBe(STAGE_TWO);
});

test("rank grades the deaths on this stage, not on earlier ones", () => {
  const next = update({ kind: "nextStage" }, cleared(STAGE_ONE));
  expect(stageRank(next)).toBe("S");
  expect(stageRank(patchRun(next, { lives: 1 }))).toBe("C");
});

test("there is no next stage mid-run, after a loss, or past the last boss", () => {
  const live = initArcadeWorld(7, buildRunConfig("heavy", "normal", "stage"));
  const lost = { ...cleared(STAGE_ONE), winner: null };
  for (const w of [live, lost, cleared(STAGE_FOUR)]) {
    expect(nextStage(w)).toBeNull();
    expect(update({ kind: "nextStage" }, w)).toBe(w);
  }
});

test("only the end of a stage run is banked, on its own board", () => {
  expect(runScore(cleared(STAGE_ONE))).toBeNull();
  expect(runScore(cleared(STAGE_FOUR), 42)).toEqual({
    board: "stage-normal",
    entry: { score: 4200, wave: 4, kills: 31, archetype: "heavy", at: 42 },
  });
  const lost = { ...cleared(STAGE_TWO), winner: null };
  expect(runScore(lost)?.entry.wave).toBe(2);
});

const starters = (r: ReturnType<typeof runtime>) =>
  createStarters(r.sim, r.ui, r.state, r.recorder);

const runtime = (stage: StageScript) => {
  const sim: Sim = {
    world: cleared(stage),
    memory: NO_MEMORY,
    simRate: 0,
    reinforceRate: 0,
  };
  const ui = {
    banner: signal(""),
    epilogue: signal(""),
    skip: signal(null),
    light: signal(0),
    directOn: signal(false),
    chromeHidden: signal(true),
  } as unknown as Ui;
  const state = initLoopState();
  const recorder = createRecorder();
  let shown = 0;
  const end = () =>
    handleArcadeEnd(sim.world, ui, state, () => () => {
      shown += 1;
    });
  const dispatch = (msg: Msg) => {
    recorder.note(msg);
    const before = sim.world;
    sim.world = update(msg, before);
    sim.memory = remember(sim.memory, before, sim.world);
  };
  const go = (path?: PathId) => goDown(sim, state, dispatch, path);
  /** Flies on, and counts the frames on which a card would be up. */
  const fly = (frames: number) => {
    let asked = 0;
    for (let i = 0; i < frames; i++) {
      dispatch({ kind: "tick", steps: 2, now: i * 16 });
      givePath(sim, dispatch);
      if (runOf(sim.world).offer) asked += 1;
    }
    return asked;
  };
  /** Frames of a running match. A paused one has none. */
  const pass = (ms: number) => {
    for (let t = 0; t < ms; t += 50) stepWait(state, 0.05);
  };
  return {
    ...{ sim, ui, state, recorder, dispatch, end, go, fly, pass },
    resultsShown: () => shown,
  };
};

test("a cleared stage waits for a press, and the last one speaks first", () => {
  const mid = runtime(STAGE_ONE);
  mid.end();
  mid.pass(600_000);
  expect(mid.resultsShown()).toBe(1);
  expect(mid.sim.world.config.run?.stage).toBe(STAGE_ONE);
  mid.go();
  expect(mid.sim.world.config.run?.stage).toBe(STAGE_TWO);
  expect(mid.state.resetScheduled).toBe(false);

  const last = runtime(STAGE_FOUR);
  last.end();
  last.end();
  last.pass(1400);
  expect(last.ui.epilogue.val).toBe(""); // the last blast plays out first
  const said: string[] = [];
  last.ui.epilogue.subscribe(() => said.push(last.ui.epilogue.val));
  last.pass(EPILOGUE_LINE_MS * endingOf(false).length - 1000);
  expect(said).toEqual([...endingOf(false)]);
  expect(last.resultsShown()).toBe(0);
  last.pass(1100);
  expect(last.ui.epilogue.val).toBe("");
  expect(last.resultsShown()).toBe(1);

  const lost = runtime(STAGE_FOUR);
  lost.sim.world = { ...lost.sim.world, winner: null };
  lost.end();
  lost.pass(1500);
  expect(lost.resultsShown()).toBe(1);
});

test("a press brings the next of the last words, once they were all heard", () => {
  const press = (r: ReturnType<typeof runtime>) => {
    skipLine(r.ui, r.state);
    r.pass(100);
  };
  kv.setItem("ganymede-ending-seen", "");
  const first = runtime(STAGE_FOUR);
  first.end();
  press(first); // the last blast plays out, whatever the hands do
  expect(first.ui.epilogue.val).toBe("");
  first.pass(1500);
  press(first);
  expect(first.ui.epilogue.val).toBe(endingOf(false)[0]);
  first.pass(EPILOGUE_LINE_MS * endingOf(false).length);
  expect(first.resultsShown()).toBe(1);

  const again = runtime(STAGE_FOUR);
  again.end();
  again.pass(1600);
  for (const line of endingOf(false)) {
    expect(again.ui.epilogue.val).toBe(line);
    // The gate shuts from "I am staying." on, whoever hurries.
    expect(again.state.shut).toBe(line < "end-3" ? null : 0);
    press(again);
  }
  expect(again.resultsShown()).toBe(1);
});

test("a restart under the last words ends them", () => {
  const r = runtime(STAGE_FOUR);
  r.end();
  r.pass(2000);
  expect(r.ui.epilogue.val).toBe(endingOf(false)[0]);
  starters(r).startArcadeMatch(
    buildRunConfig("heavy", "normal", "stage", STAGE_ONE),
  );
  expect(r.ui.epilogue.val).toBe("");
  r.pass(30000);
  expect(r.ui.epilogue.val).toBe("");
  expect(r.resultsShown()).toBe(0);
});

test("the results tell a win from a loss, and a best from a repeat", () => {
  const won = closeRun(cleared(STAGE_FOUR));
  expect(won).toMatchObject({ score: 4200, best: 0, newBest: false });
  expect(won.story).toContain("You hold it shut.");
  expect(won.grade).not.toBeNull();
  // The same score again only ties, and a loss has no grade.
  const lost = closeRun({ ...cleared(STAGE_FOUR), winner: null });
  expect(lost).toMatchObject({ best: 4200, newBest: false, grade: null });
  const more = { ...cleared(STAGE_FOUR), score: { cyan: 5000 } };
  expect(closeRun(patchRun(more, { kills: 0 })).newBest).toBe(false);
  const best = closeRun({ ...more, score: { cyan: 6000 } });
  expect(best).toMatchObject({ best: 5000, newBest: true });
});

test("the way down says how many locks are open, and who spoke last", () => {
  expect(clearedStage(cleared(STAGE_ONE))).toEqual({
    next: STAGE_TWO,
    locks: 1,
    said: "approach-clear",
    paths: [],
    grade: "A",
    score: 4200,
  });
  expect(clearedStage(cleared(STAGE_THREE))).toMatchObject({
    next: STAGE_FOUR,
    locks: 3,
    said: "core-clear",
  });
  expect(clearedStage(cleared(STAGE_FOUR))).toBeNull();
  const lost = { ...cleared(STAGE_ONE), winner: null };
  expect(clearedStage(lost)).toBeNull();
});

test("the way down asks for the path, and only once", () => {
  const asks = (stage: StageScript, path?: PathId) =>
    clearedStage(patchRun(cleared(stage), { path }))?.paths;
  expect(asks(STAGE_ONE)).toEqual([]);
  expect(asks(STAGE_TWO)).toEqual(pathsOf("heavy"));
  expect(asks(STAGE_THREE, "reef")).toEqual([]);
});

test("a path chosen on the way down opens no card, and the run replays", () => {
  const r = runtime(STAGE_TWO);
  const launched = r.sim.world.config;
  r.recorder.begin({ world: r.sim.world, launched });
  r.go("reef");
  r.go("furnace"); // a second press, while the page fades
  expect(runOf(r.sim.world).path).toBeUndefined();
  expect(r.fly(100)).toBe(0);
  expect(runOf(r.sim.world).path).toBe("reef");
  expect(r.sim.world.age).toBe(200); // and no step was lost
  const text = r.recorder.recording(r.sim.world) ?? "";
  expect(text.match(/pickAugment/g)).toHaveLength(1);
  expect(playBack(text).same).toBe(true);
  // A growth offer is another question.
  r.sim.world = patchRun(r.sim.world, { offer: ["plating"] });
  r.fly(1);
  expect(r.recorder.recording(r.sim.world)?.match(/pickAugment/g)).toHaveLength(
    1,
  );
});

/** The run, put away and opened again. */
const reopened = (r: ReturnType<typeof runtime>) => {
  let held = "";
  const store: Kv = {
    getItem: () => held,
    setItem: (_key, text) => {
      held = text;
    },
  };
  const { world, memory } = r.sim;
  saveRun({ world, memory, launched: world.config }, store);
  const next = runtime(STAGE_ONE);
  starters(next).resumeRun(loadRun(store) as SavedRun);
  return next;
};

test("a run put away on the way down asks once, whenever that was", () => {
  // Before the choice, the card of the stage asks.
  const before = reopened(runtime(STAGE_TWO));
  expect(before.fly(100)).toBeGreaterThan(0);
  before.dispatch({ kind: "pickAugment", id: "furnace" });
  expect(reopened(before).fly(100)).toBe(0);
  // After it, and before the stage asked, the answer waits in the save.
  const after = runtime(STAGE_TWO);
  after.go("reef");
  after.fly(2);
  const again = reopened(after);
  expect(runOf(again.sim.world).path).toBeUndefined();
  expect(again.fly(100)).toBe(0);
  expect(runOf(again.sim.world).path).toBe("reef");
  // A new run has chosen nothing.
  const stage = buildRunConfig("heavy", "normal", "stage", STAGE_THREE);
  starters(again).startArcadeMatch(stage);
  expect(again.fly(100)).toBeGreaterThan(0);
});

test("the results of a lost stage say where the pilot fell", () => {
  const lost = { ...cleared(STAGE_ONE), winner: null };
  const flown = Math.ceil((2000 / (STAGE_ONE.length ?? 0)) * 100);
  const { left, story } = closeRun(lost, STAGE_ONE);
  expect(left?.fell).toEqual([
    "fell in the Approach.",
    `${flown}% of the stage.`,
  ]);
  expect(left?.goOn).toBeUndefined();
  expect(story).toContain("CONTROL has another pilot.");
  // It goes on only from a later stage than the run began in, and not from a win.
  const deep = closeRun({ ...cleared(STAGE_FOUR), winner: null }, STAGE_ONE);
  expect(deep.left?.goOn).toEqual({ from: STAGE_FOUR, start: STAGE_ONE });
  const won = closeRun(cleared(STAGE_FOUR), STAGE_ONE);
  expect(won.left).toMatchObject({ fell: [], goOn: undefined });
});

test("a restart before the way down opens is not overwritten by the next stage", () => {
  const r = runtime(STAGE_ONE);
  r.end();
  starters(r).startArcadeMatch(
    buildRunConfig("heavy", "normal", "stage", STAGE_ONE),
  );
  const restarted = r.sim.world;
  r.pass(4000);
  expect(r.sim.world).toBe(restarted);
});

test("the way down keeps the marks, and only a new run forgets them", () => {
  const memory: Memory = { ...NO_MEMORY, marks: { listened: null }, orders: 1 };
  const r = runtime(STAGE_THREE);
  r.sim.memory = memory;
  expect(clearedStage(r.sim.world, memory)?.said).toBe("core-clear-listened");
  const above = r.sim.world;
  r.go();
  expect(remember(memory, above, r.sim.world)).toBe(memory);

  const launched = buildRunConfig("heavy", "normal", "stage", STAGE_THREE);
  starters(r).startArcadeMatch(launched);
  expect(r.sim.memory).toEqual(NO_MEMORY);
  // A save of another build may not know all that this one counts.
  const { orders: _, drift: __, reply: ___, ...older } = memory;
  const saved = { world: r.sim.world, launched, memory: older as Memory };
  starters(r).resumeRun(saved);
  expect(r.sim.memory).toEqual({ ...memory, orders: 0 });
});

test("a wreck is found on a stage after a loss, and nowhere else", () => {
  const r = runtime(STAGE_ONE);
  const launch = (shape: "stage" | "arena" | "daily") => {
    starters(r).startArcadeMatch(buildRunConfig("scout", "normal", shape));
    const { follows, wreck } = r.sim.memory;
    return { follows, hull: wreck?.hull };
  };
  const nobody = { follows: false, hull: undefined };
  expect(launch("stage")).toEqual(nobody);
  closeRun({ ...cleared(STAGE_TWO), winner: null });
  expect(launch("stage")).toEqual({ follows: true, hull: "heavy" });
  expect(launch("arena")).toEqual(nobody);
  expect(launch("daily")).toEqual(nobody);
  closeRun(cleared(STAGE_FOUR));
  expect(launch("stage")).toEqual({ follows: true, hull: undefined });
  // A battle with no pilot has nothing to remember either.
  starters(r).startMatch(DEFAULT_CONFIG);
  expect(r.sim.memory).toEqual(NO_MEMORY);
});

test("the results name what the pilot did, and nothing that they did not", () => {
  const lost = { ...cleared(STAGE_ONE), winner: null };
  expect(closeRun(lost, STAGE_ONE).left?.remembers).toEqual([]);
  const marks = { obeyed: null, bones: "approach-move" } as const;
  const memory = { ...NO_MEMORY, marks };
  expect(closeRun(lost, STAGE_ONE, memory).left?.remembers).toEqual([
    "You waited behind the bones.",
    "You stood where CONTROL said.",
  ]);
});

test("a launch opens the stick toggle on the format's own control model", () => {
  const r = runtime(STAGE_ONE);
  const { startArcadeMatch } = starters(r);
  startArcadeMatch(buildRunConfig("heavy", "normal", "stage"));
  expect(r.ui.directOn.val).toBe(true);
  startArcadeMatch(buildRunConfig("heavy", "normal", "arena"));
  expect(r.ui.directOn.val).toBe(false);
});

test("winning a retried stage keeps stage identity and advances to the next stage", () => {
  const base = buildRunConfig("heavy", "normal", "stage", STAGE_ONE);
  const retried = initArcadeWorld(5, {
    ...base,
    run: base.run && { ...base.run, skipCruise: true },
  });
  expect(retried.scrollY).toBe(0);
  expect(breathAge(retried)).toBe(0);
  const won: World = {
    ...retried,
    winner: "cyan",
    run: retried.run && { ...retried.run, over: true },
  };
  expect(nextStage(won)).toBe(STAGE_TWO);
  const next = update({ kind: "nextStage" }, won);
  expect(next.config.run?.stage).toBe(STAGE_TWO);
  expect(next.config.run?.skipCruise).toBeUndefined();
  expect(next.scrollY).toBe(STAGE_TWO.cruise ?? 0);
});

test("a weapon core still owed at the clear is owed on the next stage", () => {
  const drop = { ids: [7], x: 1, y: 2 };
  const next = update(
    { kind: "nextStage" },
    {
      ...cleared(STAGE_ONE),
      stageDrops: [
        { ...drop, kind: 13 }, // CORE_KIND
        { ...drop, kind: 1 },
      ],
    },
  );
  expect(next.stageDrops).toEqual([{ ...drop, kind: 13, ids: [] }]);
});
