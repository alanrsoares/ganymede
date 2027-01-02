// The story holds together on every route (scripts/lib/plot.ts). A failure here
// names the lines to read again. It does not know if they still make sense.
import { expect, test } from "bun:test";
import { MARKS, type Mark } from "~/runtime/marks";
import { LINES, type LineId } from "~/ui/lines";
import { ARCHETYPES } from "~/world";
import {
  LINKS,
  looseEnds,
  PAGES,
  type Route,
  strayQuotes,
  walk,
  wornLinks,
} from "../scripts/lib/plot";

const ALL = Object.keys(MARKS) as Mark[];
/** Every set of marks: one bit for each. */
const SETS = Array.from({ length: 2 ** ALL.length }, (_, bits) =>
  ALL.filter((_, i) => bits & (1 << i)),
);
const ROUTES: Route[] = SETS.flatMap((marks) => [
  { story: true, hull: "fighter", marks, follows: false },
  ...ARCHETYPES.flatMap((hull) =>
    [false, true].map((follows) => ({ story: false, hull, marks, follows })),
  ),
]);
const WALKS = ROUTES.map(walk);

test("no line leans on words that were changed", () => {
  expect(wornLinks()).toEqual([]);
});

test("on every route, what a line leans on was said before it", () => {
  expect([...new Set(WALKS.flatMap(looseEnds))]).toEqual([]);
});

test("every line is heard on some route", () => {
  const heard = new Set<string>(WALKS.flatMap((w) => w.map((l) => l.id)));
  const ids = Object.keys(LINES) as LineId[];
  expect(ids.filter((id) => !heard.has(id))).toEqual([]);
  expect(Object.keys(LINKS).filter((id) => !heard.has(id))).toEqual([]);
});

test("a pilot who missed it leaves a loose end, and so does a lost line", () => {
  const [story] = WALKS;
  const without = (id: LineId) => looseEnds(story.filter((l) => l.id !== id));
  expect(without("core-elder-3").join()).toContain("relay-scout-lock");
  // Another pilot is not enough where the speaker must know it.
  const other = story.map((l) => ({
    ...l,
    pilot: l.id === "trench-alone-heavy" ? ("scout" as const) : l.pilot,
  }));
  expect(looseEnds(other).join()).toContain("relay-heavy-last");
});

test("the document and the pages say what the script says", async () => {
  const doc = await Bun.file("docs/stages.md").text();
  expect(strayQuotes(doc)).toEqual([]);
  expect(strayQuotes("| Line |\n| - |\n| Nobody says it. (now) |")).toEqual([
    'docs/stages.md:3: nobody says "Nobody says it."',
  ]);
  for (const { file, text } of Object.values(PAGES))
    expect(await Bun.file(file).text()).toContain(text);
});
