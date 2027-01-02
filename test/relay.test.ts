// The story mode: one pilot for each stage, and a recorder that goes from hand
// to hand.

import { expect, test } from "bun:test";
import {
  asksPath,
  chapterStart,
  chapterToAsk,
  chapterWorld,
} from "~/runtime/chapter";
import { lastFlight } from "~/runtime/lastFlight";
import { memoryOf, NO_MEMORY, remember } from "~/runtime/marks";
import { clearedStage, closeRun, handOver } from "~/runtime/report";
import { walk } from "~/story/plot";
import { CHAPTERS, chapterRun, reach, reached } from "~/story/relay";
import {
  clipOf,
  endingOf,
  LINES,
  type LineId,
  lastOf,
  lineFor,
  wreckSays,
} from "~/ui/lines";
import {
  initArcadeWorld,
  pathsOf,
  SCROLL_RATE,
  STAGES,
  type World,
} from "~/world";
import { BREATH_GENS } from "~/world/breath";

const store = () => {
  const kept = new Map<string, string>();
  return {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
  } as unknown as Storage;
};

/** All that is said in the cruise of a chapter, in its order, to a pilot who
 * stays in the corner and never flies close to the ship. */
const cruiseOf = (chapter: number): LineId[] => {
  const said: LineId[] = [];
  let world: World = chapterWorld(chapterRun(chapter));
  let memory = memoryOf(chapter);
  for (let y = -world.scrollY; y < 20; y += 2) {
    const next = { ...world, scrollY: -y, age: world.age + 5 };
    memory = remember(memory, world, next);
    world = next;
    const line = lineFor(world, memory) ?? wreckSays(world, memory);
    if (line && !said.includes(line)) said.push(line);
  }
  return said;
};

test("each pilot takes the recorder, then speaks, then hears the offer", () => {
  const order = [
    [
      "approach-memo-1",
      "relay-heavy-recorder",
      "relay-heavy-alone",
      "relay-heavy-open",
    ],
    [
      "relay-heavy-recorder",
      "relay-interceptor-recorder",
      "relay-interceptor-seven",
      "relay-interceptor-open",
    ],
    [
      "relay-interceptor-recorder",
      "relay-scout-recorder",
      "relay-scout-lock",
      "relay-scout-alone",
      "relay-scout-open",
    ],
  ];
  for (const [i, want] of order.entries()) {
    const said = cruiseOf(i + 1);
    expect(said.filter((id) => (want as string[]).includes(id))).toEqual(
      want as LineId[],
    );
    expect(said.slice(0, want.length - 1)).toEqual(
      want.slice(0, -1) as LineId[],
    );
  }
});

test("the printed script has the order of the game", () => {
  const route = { story: true, marks: [], follows: false } as const;
  const said = walk({ ...route, hull: "fighter" });
  for (const [i, { stage }] of CHAPTERS.entries()) {
    const cruise = cruiseOf(i);
    const script = said.filter(
      (l) => l.stage === stage.name && l.by !== "page",
    );
    expect(script.slice(0, cruise.length).map((l) => l.id)).toEqual(cruise);
  }
});

test("the first pilot finds nobody, and is sent for the wing", () => {
  expect(memoryOf(0).wreck).toBeNull();
  expect(cruiseOf(0).at(-1)).toBe("relay-fighter-open");
});

test("the recorder repeats what the lock said to the pilot before", () => {
  expect(LINES["relay-scout-lock"].text).toBe(LINES["core-elder-3"].text);
  // A memo that is said again has the words of the clip that it plays.
  for (const line of Object.values(LINES)) {
    if (!("clip" in line)) continue;
    const { hull, clip } = line;
    const from = (Object.keys(LINES) as LineId[]).find(
      (id) => !("clip" in LINES[id]) && !!hull && clipOf(id, hull) === clip,
    );
    expect(from && LINES[from].text).toBe(line.text);
  }
});

test("the stage mode keeps its own words", () => {
  const world = initArcadeWorld(1, chapterRun(1));
  const at = (cells: number) =>
    lineFor({ ...world, scrollY: -cells }, NO_MEMORY);
  expect(at(-1160)).toBe("trench-memo-4");
  expect(at(5)).toBe("trench-open");
  expect(endingOf(false)).toEqual([
    "end-1",
    "end-2",
    "end-3",
    "end-4",
    "end-5",
  ]);
  expect(endingOf(true)).toEqual([
    "end-1",
    "relay-end-2",
    "relay-end-3",
    "relay-end-4",
    "relay-end-home",
    "relay-end-5",
  ]);
});

test("the page after a lock says who stays and who goes down", () => {
  for (const [i, { hull }] of CHAPTERS.slice(0, -1).entries()) {
    const world = initArcadeWorld(1, chapterRun(i));
    const team = world.config.run?.playerTeam ?? "";
    const cleared = clearedStage(
      {
        ...world,
        winner: team,
        run: world.run && { ...world.run, over: true },
      },
      memoryOf(i),
    );
    expect(cleared?.next).toBe(STAGES[i + 1]);
    expect(cleared?.relay).toEqual({ stays: hull, next: CHAPTERS[i + 1].hull });
    expect(cleared?.said).toBe(`relay-${hull}-last` as LineId);
    // The page asks the pilot who goes down, before the recorder plays.
    const asks = STAGES[i + 1].choice !== undefined;
    expect(cleared?.paths).toEqual(asks ? pathsOf(CHAPTERS[i + 1].hull) : []);
  }
});

test("no chapter opens on the card: the page before it asks for the path", () => {
  const asked = CHAPTERS.map((_, i) => i).filter(asksPath);
  expect(asked).toEqual([2, 3]);
  const live = initArcadeWorld(1, chapterRun(0));
  for (const [i, { hull, stage }] of CHAPTERS.entries()) {
    const kept = chapterStart(stage, live);
    expect(chapterToAsk(kept)).toBe(asksPath(i) ? i : null);
    if (!asksPath(i)) continue;
    expect(handOver(i)).toMatchObject({ next: stage, paths: pathsOf(hull) });
    const [path] = pathsOf(hull);
    const memory = { ...memoryOf(i), path };
    expect(chapterToAsk({ ...kept, memory })).toBeNull();
    // The stage mode flies to the place where the stage asks.
    expect(chapterToAsk({ ...kept, memory: NO_MEMORY })).toBeNull();
  }
});

test("a Fighter who spares the whole patrol ends with other words", () => {
  const told = memoryOf(0);
  expect(lastOf(STAGES[0], told)).toBe("relay-fighter-last");
  const spared = { ...told, marks: { mercy: null } };
  expect(lastOf(STAGES[0], spared)).toBe("relay-fighter-last-mercy");
  expect(lastOf(STAGES[3], spared)).toBeNull();
});

test("a chapter has a shorter cruise, and is still the stage of the roster", () => {
  for (const [i, { stage }] of CHAPTERS.entries()) {
    const near = chapterWorld(chapterRun(i));
    const far = initArcadeWorld(1, chapterRun(i));
    expect(near.scrollY).toBeLessThan(far.scrollY);
    expect(near.config.run?.stage).toBe(stage);
    // The water keeps its time: cell 0 comes at the same place of a breath.
    const breaths = (far.scrollY - near.scrollY) / SCROLL_RATE / BREATH_GENS;
    expect(breaths).toBeCloseTo(Math.round(breaths));
    const again = { ...chapterRun(i) };
    const retry = {
      ...again,
      run: again.run && { ...again.run, skipCruise: true },
    };
    expect(chapterWorld(retry).scrollY).toBe(initArcadeWorld(1, retry).scrollY);
  }
});

test("a pilot who falls flies again, and leaves no wreck to the stage mode", () => {
  const { left, story } = closeRun(
    initArcadeWorld(1, chapterRun(1)),
    STAGES[1],
    { ...memoryOf(1), memos: ["trench-open"] },
  );
  expect(left?.memos).toEqual([]);
  expect(story).toContain("try again");
  expect(lastFlight()?.hull).not.toBe(CHAPTERS[1].hull);
});

test("the next chapter is kept with its own pilot and the recorder", () => {
  const live = initArcadeWorld(1, chapterRun(0));
  const { world, memory } = chapterStart(STAGES[1], live);
  expect(world.config.run?.playerArchetype).toBe("heavy");
  expect(memory?.story).toBe(true);
  expect(memory?.wreck?.memo).toBe("approach-memo-1");
});

test("a chapter stays open, and an earlier one closes none", () => {
  const kept = store();
  expect(reached(kept)).toBe(0);
  reach(2, kept);
  reach(1, kept);
  expect(reached(kept)).toBe(2);
  reach(9, kept);
  kept.setItem("ganymede.relay.v1", "nonsense");
  expect(reached(kept)).toBe(0);
});
