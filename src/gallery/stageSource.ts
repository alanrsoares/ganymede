// Write moves from the stage timeline back into the text of world/stages.ts.
// The file stays hand-written: only the two numbers of a moved item change, and
// items trade places when one passes another.

import type { StageScript } from "~/world";

const LISTS = ["entries", "structures"] as const;
type ListName = (typeof LISTS)[number];
/** Cells along the stage, then across it. */
type Place = readonly [at: number, x: number];

export interface Move {
  readonly list: ListName;
  readonly index: number;
  readonly from: Place;
  readonly to: Place;
}

/** What has moved between two scripts that list the same items. */
export const movesOf = (was: StageScript, is: StageScript): readonly Move[] =>
  LISTS.flatMap((list) =>
    (was[list] ?? []).flatMap((item, index): Move[] => {
      const to = is[list]?.[index] ?? item;
      if (to.at === item.at && to.x === item.x) return [];
      return [{ list, index, from: [item.at, item.x], to: [to.at, to.x] }];
    }),
  );

const COMMENT_OR_TEXT = /\/\/.*|\/\*[\s\S]*?\*\/|"(?:[^"\\]|\\.)*"/g;
const DEPTH: Readonly<Record<string, number>> = {
  "(": 1,
  "[": 1,
  "{": 1,
  ")": -1,
  "]": -1,
  "}": -1,
  ",": 0,
};

/** Where each element of the array literal that opens at `open` begins and ends. */
const elements = (text: string, open: number): [number, number][] => {
  // Blanks for the comments and strings keep every place, and hide their commas.
  const bare = text.replace(COMMENT_OR_TEXT, (m) => m.replace(/\S/g, " "));
  const spans: [number, number][] = [];
  const push = (from: number, to: number) => {
    const item = bare.slice(from, to);
    if (item.trim())
      spans.push([to - item.trimStart().length, from + item.trimEnd().length]);
  };
  let depth = 0;
  let from = open + 1;
  for (let i = from; i < bare.length; i++) {
    const step = DEPTH[bare[i]];
    if (step === undefined) continue;
    depth += step;
    if (depth > 0 || (depth === 0 && step !== 0)) continue;
    push(from, i);
    from = i + 1;
    if (depth < 0) return spans;
  }
  throw new Error("the list has no end");
};

// `wave(30, 140, …)`, `base(640, 240, …)` or `{ at: 30, x: 110, … }`.
const PLACE = /^((?:wave|base)\(\s*|\{\s*at:\s*)(\d+)(,\s*(?:x:\s*)?)(\d+)/;

const placeOf = (item: string): Place => {
  const m = PLACE.exec(item);
  if (!m) throw new Error(`no place to change in: ${item.slice(0, 60)}`);
  return [Number(m[2]), Number(m[4])];
};

const isPlace = (p: unknown): p is Place =>
  Array.isArray(p) &&
  p.length === 2 &&
  p.every((n) => Number.isInteger(n) && n >= 0);

const moveItem = (items: string[], { index, from, to }: Move): void => {
  const item = items[index];
  if (!item || !isPlace(from) || !isPlace(to))
    throw new Error("not a move of this stage");
  if (String(placeOf(item)) !== String(from))
    throw new Error("stages.ts has changed since this page was loaded");
  items[index] = item.replace(PLACE, `$1${to[0]}$3${to[1]}`);
};

const moveInList = (
  text: string,
  open: number,
  moves: readonly Move[],
): string => {
  const spans = elements(text, open);
  const items = spans.map(([from, to]) => text.slice(from, to));
  for (const move of moves) moveItem(items, move);
  const ordered = items.toSorted((a, b) => placeOf(a)[0] - placeOf(b)[0]);
  // From the last to the first, so that the earlier spans stay true.
  return spans.reduceRight(
    (out, [from, to], i) => out.slice(0, from) + ordered[i] + out.slice(to),
    text,
  );
};

/** The text of stages.ts after `moves` in the stage called `stage`. */
export const moveInSource = (
  text: string,
  stage: string,
  moves: readonly Move[],
): string => {
  const begin = text.indexOf(`: StageScript = {\n  name: "${stage}",`);
  if (begin < 0) throw new Error(`stages.ts has no stage called ${stage}`);
  return LISTS.reduce((out, list) => {
    const mine = moves.filter((m) => m.list === list);
    if (mine.length === 0) return out;
    const head = `\n  ${list}: [`;
    const open = out.indexOf(head, begin);
    if (open < 0 || open > out.indexOf("\n};", begin))
      throw new Error(`${stage} has no ${list}`);
    return moveInList(out, open + head.length - 1, mine);
  }, text);
};
