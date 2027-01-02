import { expect, test } from "bun:test";
import {
  Children,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { type Kv, kv } from "~/drydock/env";
import { BARE, HullPicture } from "~/ui/hullForm";
import {
  clipOf,
  endingOf,
  isFor,
  isMemo,
  LINES,
  type LineId,
} from "~/ui/lines";
import { createMemoLog, recorderOf } from "~/ui/memos";
import { PilotMemos } from "~/ui/pilotMemos";
import { ARCHETYPES, type Archetype, PATHS } from "~/world";

const KEY = "ganymede.memos.v1";
const MEMOS = (Object.keys(LINES) as LineId[]).filter(isMemo);

const after = (hull: Archetype, ...lines: LineId[]): Kv => {
  const map = new Map<string, string>();
  const storage: Kv = {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
  };
  const note = createMemoLog(storage);
  for (const id of lines) note(id, hull);
  return storage;
};

test("a page has the memos of its own pilot, in the order of the story", () => {
  const storage = after("heavy", "trench-memo-4", "approach-memo-2");
  expect(recorderOf("heavy", storage)).toEqual({
    memos: ["approach-memo-2", "trench-memo-4"],
    more: true,
  });
  for (const hull of ARCHETYPES.filter((a) => a !== "heavy"))
    expect(recorderOf(hull, storage)).toEqual({ memos: [], more: true });
});

test("memo one stands once, with its number if that was heard", () => {
  const [first, follows] = [
    "approach-memo-1",
    "approach-memo-1-follows",
  ] as const;
  const page = (...ids: LineId[]) =>
    recorderOf("scout", after("scout", ...ids));
  expect(page(follows).memos).toEqual([follows]);
  expect(page(first).memos).toEqual([first]);
  expect(page(follows, first).memos).toEqual([first]);
});

test("the last memos wait for the end of the ending", () => {
  const page = (...ids: LineId[]) =>
    recorderOf("scout", after("scout", ...ids));
  for (const story of [false, true]) {
    const last = endingOf(story).filter(isMemo);
    expect(page(...last.slice(0, -1)).memos).toEqual([]);
    expect(page(...last).memos).toEqual(last);
  }
});

test("a pilot who left all of them has none of the Elder or of another", () => {
  for (const hull of ARCHETYPES) {
    const { memos, more } = recorderOf(hull, after(hull, ...MEMOS));
    expect(more).toBe(false);
    expect(MEMOS.filter((id) => !memos.includes(id))).toEqual(
      MEMOS.filter(
        (id) =>
          !isFor(id, hull) ||
          // It stands there once, as the stage mode says it.
          "clip" in LINES[id] ||
          id === "core-memo-8" ||
          id === "approach-memo-1-follows",
      ),
    );
  }
});

/** What this gives while the browser of the player holds these memos. */
const holding = <T,>(ids: readonly LineId[], read: () => T): T => {
  const kept = kv.getItem(KEY) ?? "[]";
  kv.setItem(KEY, JSON.stringify(ids.map((id) => clipOf(id, "heavy"))));
  const found = read();
  kv.setItem(KEY, kept);
  return found;
};

test("the page says so while a memo is missing, and names no body", () => {
  const page = (...ids: LineId[]) =>
    holding(ids, () =>
      renderToStaticMarkup(<PilotMemos hull="heavy" say={() => {}} />),
    );
  const [none, all] = [page(), page(...MEMOS)];
  expect(none).toContain("Wants to bring somebody home.");
  expect(none.match(/No record\./g)).toHaveLength(1);
  expect(none).not.toContain("<button");
  expect(all).not.toContain("No record.");
  expect(all).toContain(LINES["trench-alone-heavy"].text);
  for (const { label } of Object.values(PATHS))
    expect(none + all).not.toContain(label);
});

interface Part {
  readonly children?: ReactNode;
  readonly onClick?: () => void;
}

const partsOf = (node: ReactNode): ReactElement<Part>[] =>
  Children.toArray(node).flatMap((el) =>
    isValidElement<Part>(el) ? [el, ...partsOf(el.props.children)] : [],
  );

test("a press says the memo of that pilot, and the picture keeps the secret", () => {
  const said: string[] = [];
  const parts = holding(["approach-memo-2", "trench-alone-heavy"], () =>
    partsOf(PilotMemos({ hull: "heavy", say: (clip) => said.push(clip) })),
  );
  for (const { props } of parts) props.onClick?.();
  expect(said).toEqual(["approach-memo-2-heavy", "trench-alone-heavy"]);
  const picture = parts.find(({ type }) => type === HullPicture);
  expect(picture?.props).toMatchObject({ hull: "heavy", gear: BARE });
  expect(BARE).toMatchObject({ pathA: 0, pathB: 0 });
});
