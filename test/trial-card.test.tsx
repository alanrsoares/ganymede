// The trial card on the way down. It goes when the card goes.

import { afterEach, beforeEach, expect, jest, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { ClearedStage } from "~/runtime/report";
import { loadRun, saveRun } from "~/runtime/savedRun";
import { buildRunConfig } from "~/ui/arcade-lobby";
import { clipOf, isMemo, type LineId, shown } from "~/ui/lines";
import {
  ANSWERS,
  type Answer,
  LINE_MS,
  TrialCard,
  trialOf,
} from "~/ui/trialCard";
import { WaysOut } from "~/ui/wayDown";
import {
  ARCHETYPES,
  type Archetype,
  initArcadeWorld,
  STAGE_ONE,
  STAGE_TWO,
  STAGES,
  type StageScript,
  type World,
} from "~/world";
import { secondsOf } from "../scripts/lib/speakers";

beforeEach(() => void jest.useFakeTimers());
afterEach(() => void jest.useRealTimers());

const run = (stage: StageScript, hull: Archetype = "heavy"): World =>
  initArcadeWorld(5, buildRunConfig(hull, "normal", "stage", stage));

/** The card after this world, and all that is heard from it. */
const card = (world: World) => {
  const heard: string[] = [];
  const trial = trialOf(world, {
    recall: (clip) => heard.push(clip),
    hush: () => heard.push("hush"),
  });
  if (!trial) return null;
  const page = () =>
    renderToStaticMarkup(<TrialCard trial={trial} onAnswer={() => {}} />);
  return { ...trial, heard, page };
};
const first = (hull?: Archetype) => {
  const it = card(run(STAGE_ONE, hull));
  if (!it) throw new Error("no card");
  return it;
};

test("only the first boss has a recorder in its chest", () => {
  const boxes = STAGES.map((stage) => card(run(stage)) !== null);
  expect(boxes).toEqual([true, false, false, false]);
  const arena = initArcadeWorld(5, buildRunConfig("heavy", "normal", "arena"));
  expect(card(arena)).toBeNull();
});

test("a run that was put away in the first stage finds the card too", () => {
  let held = "";
  const store = {
    getItem: () => held,
    setItem: (_: string, text: string) => {
      held = text;
    },
  };
  const world = run(STAGE_ONE, "scout");
  saveRun({ world, launched: world.config }, store);
  const back = loadRun(store);
  const it = back && card(back.world);
  it?.answer("Play it");
  expect(it?.heard).toEqual(["approach-recorder-scout"]);
  // And a boss that falls once more has a recorder that nobody touched.
  expect(back && card(back.world)?.said.val).toEqual([]);
});

test("the recorder has the voice of who plays it, and CONTROL comes after it", () => {
  for (const hull of ARCHETYPES) {
    const { answer, heard, said, page } = first(hull);
    expect(page()).toContain("The recorder of number three is in its chest.");
    expect(page().match(/<button/g)).toHaveLength(2);
    answer("Play it");
    expect(heard).toEqual([`approach-recorder-${hull}`]);
    expect(page()).not.toContain("<button");
    jest.advanceTimersByTime(LINE_MS - 1);
    expect(said.val).toHaveLength(1);
    jest.advanceTimersByTime(1);
    expect(heard).toEqual([
      `approach-recorder-${hull}`,
      "approach-recorder-played",
    ]);
    // Both stay up to be read.
    for (const line of ANSWERS["Play it"])
      expect(page()).toContain(shown(line));
    jest.advanceTimersByTime(LINE_MS * 9);
    expect(heard).toHaveLength(2);
  }
});

test("the card stands above the ways out, and the focus starts on Go down", () => {
  const trial = trialOf(run(STAGE_ONE), { recall: () => {}, hush: () => {} });
  const cleared: ClearedStage = {
    ...{ next: STAGE_TWO, locks: 1, said: null, paths: [], grade: "A" },
    score: 0,
  };
  const html = renderToStaticMarkup(
    <WaysOut
      cleared={cleared}
      card={trial && <TrialCard trial={trial} onAnswer={() => {}} />}
      onGo={() => {}}
      onLeave={() => {}}
    />,
  );
  const buttons = html.split("<button").slice(1);
  const names = buttons.map((b) => b.replace(/^[^>]*>|<.*/g, ""));
  expect(names).toEqual(["Play it", "Break it", "Save and quit", "Go down"]);
  const first = buttons.map((b) => b.includes("data-pad-first"));
  expect(first).toEqual([false, false, false, true]);
});

test("only the first answer counts", () => {
  for (const [one, other] of [
    ["Break it", "Play it"],
    ["Play it", "Break it"],
  ] as [Answer, Answer][]) {
    const { answer, said } = first();
    answer(one);
    answer(other);
    answer(one);
    jest.advanceTimersByTime(LINE_MS * 9);
    expect(said.val).toEqual([...ANSWERS[one]]);
  }
});

test("nobody speaks once the pilot has left the page", () => {
  const cut = first();
  cut.answer("Play it");
  cut.end();
  jest.advanceTimersByTime(LINE_MS * 9);
  expect(cut.heard).toEqual(["approach-recorder-heavy", "hush"]);
  // CONTROL still says "Go down." to who goes at once. The buttons take a press
  // while the page fades.
  const left = first();
  left.end();
  left.answer("Play it");
  jest.advanceTimersByTime(LINE_MS * 9);
  expect(left.heard).toEqual([]);
});

test("the recorder ends before CONTROL speaks, and is no memo of the pilot", () => {
  const seconds = (id: LineId, hull: Archetype) =>
    secondsOf(`src/assets/audio/voice/${clipOf(id, hull)}.ogg`);
  for (const hull of ARCHETYPES)
    expect(seconds("approach-recorder", hull) * 1000).toBeLessThan(LINE_MS);
  // So the codex does not miss it on the page of a pilot who broke it.
  expect(isMemo("approach-recorder")).toBe(false);
});
