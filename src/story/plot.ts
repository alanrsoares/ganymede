// The story as a graph: which earlier words each line leans on, and the order in
// which one run hears them all. `bun run plot` prints it, test/plot.test.ts
// walks every route. It knows words and order, not meaning: a person or an agent
// still has to read the script.
import { type Mark, NO_MEMORY } from "~/runtime/marks";
import { RELAY_COMES } from "~/runtime/wreck";
import { CHAPTERS } from "~/story/relay";
import { STAGE_ZERO } from "~/story/zero";
import {
  cellIn,
  isFor,
  isIn,
  LINES,
  type Line,
  type LineId,
  pick,
  type Speaker,
} from "~/ui/lines";
import { type Archetype, STAGE_ONE, STAGES, type StageScript } from "~/world";

/** What the story tells on a page, and not with a voice. */
export const PAGES = {
  "page-bones": {
    file: "src/ui/wayDown.tsx",
    before: 3,
    text: "The way down goes past the bones.",
  },
} as const;
type PageId = keyof typeof PAGES;
type Source = LineId | PageId;

interface Link {
  /** The words of this line that lean on earlier ones. */
  readonly says: string;
  /** Who said it before, and with which words. One of them is enough: they are
   * the forms that it has on different routes. */
  readonly from: Partial<Record<Source, string>>;
  /** Must the pilot who speaks, or is spoken to, have heard it? Without this it
   * is enough that the player did, from any pilot. */
  readonly own?: true;
}
const recalls = (says: string, from: Link["from"]): Link => ({ says, from });
const knows = (says: string, from: Link["from"]): Link => ({
  ...recalls(says, from),
  own: true,
});

const THREE_BEFORE: Link["from"] = {
  "approach-memo-1": "One, two and three",
  "approach-memo-1-follows": "The others went down before me.",
};
const ASLEEP: Link["from"] = { "trench-dreamer-0": "It is asleep." };
const SINGING: Link["from"] = { "trench-memo-5": "I hear singing." };
const BONES: Link["from"] = { "approach-bones": "Do not stop for the bones." };
const ONE_OPEN: Link["from"] = { "approach-clear": "One is open." };
const TWO_OPEN: Link["from"] = { "trench-clear": "Two are open." };
const STAND: Link["from"] = { "court-stop": "Stand where I say." };

/** Each line that makes no sense, or loses its point, without an earlier one. */
export const LINKS: Partial<Record<LineId, readonly Link[]>> = {
  "zero-answer": [recalls("I hear you.", { "zero-hear": "we hear you" })],
  "zero-there": [knows("I lost you.", { "zero-losing": "We are losing you." })],
  "zero-light": [
    recalls("Valkyrie one", { "zero-hear": "Valkyrie one" }),
    recalls("There is light here.", { "zero-ice": "a light under it" }),
  ],

  "approach-memo-1": [
    recalls("This is number four.", { "zero-order": "Number four." }),
  ],
  "approach-memo-1c": [knows("the first three", THREE_BEFORE)],
  "relay-fighter-alone-2": [
    knows("what I left down there", { "relay-fighter-alone": "I came back." }),
    knows("down there", { "relay-fighter-open": "down there" }),
  ],
  "approach-move": [knows("Some still move.", BONES)],
  "approach-move-bones": [knows("You stopped.", BONES)],
  "approach-memo-3": [
    knows("That patrol", { "approach-patrol": "They were lost" }),
  ],
  "approach-boss": [recalls("one of ours", { "zero-hear": "Valkyrie one" })],
  "approach-boss-mercy": [
    knows("You spared the others.", { "approach-patrol": "They were lost" }),
  ],
  "approach-seraph-1": [
    recalls("Be not afraid, child.", {
      "zero-seraph": "Be not afraid, child.",
    }),
  ],
  "approach-seraph-2": [
    knows("never yours", { "approach-boss": "one of ours" }),
  ],
  "approach-seraph-2-mercy": [
    knows("spare them", { "approach-boss-mercy": "You spared the others." }),
  ],
  "approach-lies": [
    knows("Do not answer it.", { "approach-seraph-heard": "You heard us." }),
  ],
  "approach-seraph-again": [
    knows("You held again.", { "approach-seraph-heard": "You heard us." }),
  ],
  "approach-seraph-4": [
    knows("nobody is watching", {
      "approach-seraph-2": "We were only watching.",
      "approach-seraph-2-mercy": "We saw you",
    }),
  ],
  "relay-fighter-last": [
    knows("My wing is here.", {
      "relay-fighter-open": "Your wing is down there.",
    }),
  ],
  "relay-fighter-last-mercy": [
    knows("My wing is here.", {
      "relay-fighter-open": "Your wing is down there.",
    }),
  ],
  "approach-recorder-played": [
    knows("never reported", {
      "approach-memo-1": "three do not report",
      "approach-memo-1-follows": "They do not report",
    }),
  ],

  "trench-memo-4": [knows("Control says one is open.", ONE_OPEN)],
  "relay-heavy-recorder": [
    knows("This recorder says number four.", {
      "approach-memo-1": "This is number four.",
    }),
  ],
  "trench-steer": [
    knows("Steer.", { "trench-dreamer-carried": "Now it carries you." }),
  ],
  "trench-nobody": [knows("Nobody is singing.", SINGING)],
  "trench-nobody-listened": [knows("Nobody is singing.", SINGING)],
  "trench-memo-6": [knows("about the singing", SINGING)],
  "trench-alone-fighter-2": [
    knows("what I left down there", { "trench-alone-fighter": "I came back." }),
  ],
  "trench-alone-interceptor-2": [
    knows("Three ships ahead of me.", THREE_BEFORE),
  ],
  "trench-boss": [knows("It only sleeps.", ASLEEP)],
  "trench-dreamer-1": [knows("You will wake it.", ASLEEP)],
  "trench-dreamer-1-listened": [knows("You will wake it.", ASLEEP)],
  "trench-dreamer-4": [
    knows("Who will sing to it now?", { "trench-dreamer-3": "If I stop" }),
  ],
  "trench-clear": [recalls("Two are open.", ONE_OPEN)],
  "relay-heavy-last": [
    knows("I kept the seat. Nobody is coming home.", {
      "trench-alone-heavy": "I keep one seat empty. Somebody is coming home.",
      "relay-heavy-alone": "I keep one seat empty. Somebody is coming home.",
    }),
  ],

  "core-memo-7d": [
    knows("Two of them begged me to stop.", {
      "approach-seraph-3": "Turn back.",
    }),
    knows("Two of them begged me to stop.", {
      "trench-dreamer-2": "Do not wake it.",
    }),
  ],
  "core-open": [recalls("One more.", TWO_OPEN)],
  "relay-interceptor-recorder": [
    knows("So were the last two.", {
      "relay-heavy-recorder":
        "This recorder says number four. So do my orders.",
    }),
  ],
  // The number goes on from the recorder, so it must be in the hand by then.
  "relay-interceptor-seven": [
    knows("Memo seven.", {
      "relay-interceptor-recorder": "So were the last two.",
    }),
  ],
  "core-memo-8": [recalls("the last one", TWO_OPEN)],
  "core-memo-9": [knows("memo eight", { "core-memo-8": "Memo eight." })],
  "core-squadron-mercy": [
    knows("Do not spare these.", {
      "approach-boss-mercy": "Do not spare this one.",
    }),
  ],
  "core-memo-10": [
    knows("a number three", {
      "approach-memo-1e": "number three",
      "relay-interceptor-open": "Number three is down there.",
    }),
  ],
  "core-elder-1": [
    knows("hear yourself", { "core-memo-9": "I did not record memo eight." }),
  ],
  "core-clear-listened": [recalls("Follow the singing.", SINGING)],
  "relay-interceptor-last": [
    knows("I found number three.", { "relay-interceptor-open": "Find it." }),
    knows("It had my voice.", { "core-memo-9": "I did not record" }),
  ],

  "relay-scout-lock": [
    recalls("I am not the master here. I am the lock.", {
      "core-elder-3": "I am not the master here. I am the lock.",
    }),
  ],
  "relay-scout-recorder": [
    knows("They were all number four.", {
      "relay-interceptor-recorder": "I am number four. So were the last two.",
    }),
  ],
  "court-memo-11": [
    knows("since the bones", { ...BONES, "page-bones": "past the bones" }),
  ],
  "court-last-obeyed": [knows("You obey well.", STAND)],
  "court-seen-bones": [knows("You stopped for the bones.", BONES)],
  "court-mask-1-obeyed": [knows("You stood where I said.", STAND)],
  "court-mask-1-disobeyed": [
    knows("You disobeyed me twice.", BONES),
    knows("You disobeyed me twice.", {
      "approach-boss-mercy": "You spared the others.",
    }),
  ],
  "relay-scout-mask": [
    knows("They did", { "relay-scout-recorder": "They were all number four." }),
  ],
  "court-mask-2": [
    knows("the voice with static", { "approach-open": "Go down." }),
  ],
  "relay-scout-mask-2": [
    recalls("Valkyrie one to home.", { "zero-light": "Valkyrie one to home." }),
  ],
  "court-mask-3": [
    knows("your radio", { "court-memo-11": "I opened the radio." }),
  ],
  "court-mask-4": [recalls("It is awake.", ASLEEP)],

  "end-1": [
    knows("The three were locks.", {
      "core-elder-3": "I am the lock.",
      "relay-scout-lock": "I am the lock.",
    }),
  ],
  "end-3": [knows("hold it shut", { "core-elder-2": "nothing holds it" })],
  "relay-end-3": [
    recalls("hold it shut", { "core-elder-2": "nothing holds it" }),
    knows("I am afraid.", { "relay-scout-alone": "I am afraid." }),
  ],
  // Who follows another has no number, and still calls number five.
  "end-4": [
    knows("Number five", {
      "approach-memo-1": "This is number four.",
      "approach-memo-1-follows": "The others went down before me.",
    }),
  ],
  "relay-end-4": [
    knows("If you are number four", {
      "relay-scout-recorder": "They were all number four.",
    }),
  ],
  // Home is real. The last mask may deny the radio of CONTROL, but not home.
  "relay-end-home": [
    recalls("We hear you. What do you see?", {
      "zero-hear": "we hear you. What do you see?",
    }),
    knows("We hear you.", { "court-mask-3": "I was never on your radio." }),
  ],
  "end-5": [
    knows("Go down. Break what you find.", {
      "approach-open": "Go down. Break what you find.",
    }),
  ],
  "relay-end-5": [
    recalls("Number four. Go down.", { "zero-order": "Number four. Go down." }),
  ],
};

/** One way through the story. In the relay each chapter has its own hull. */
export interface Route {
  readonly story: boolean;
  readonly hull: Archetype;
  readonly marks: readonly Mark[];
  readonly follows: boolean;
}

export interface Said {
  readonly id: Source;
  readonly by: Speaker | "page" | "recorder";
  readonly text: string;
  readonly stage: string;
  /** Who flies, and hears it. Nobody that we meet again flies chapter 0. */
  readonly pilot: Archetype | null;
  /** Only when a press asks for it, so nothing may lean on it. */
  readonly asked: boolean;
}

/** Can a pilot earn it there? The rules are in src/runtime/marks.ts. */
const EARNED: Record<Mark, (stage: StageScript) => boolean> = {
  bones: (s) => !!s.bones?.length,
  mercy: (s) => !!s.flips?.some((f) => f.goesDark),
  answered: (s) => s.name === STAGE_ONE.name,
  carried: (s) => s.breath !== undefined,
  listened: (s) => s.entries.some((e) => e.calls),
  obeyed: (s) => !!s.landing?.orders.length,
};

/** After all cells: a boss, its death and the last words. */
const AFTER = 1e6;
/** The cell at which a line comes. One that waits for something else comes after
 * the line that stands before it. */
const cellOf = (line: Line, before: number, story: boolean): number => {
  const { when, stage } = line;
  const cell = cellIn(line, story);
  if (cell !== null) return cell;
  if (typeof when === "string") return AFTER;
  if ("form" in when || "dying" in when) return AFTER;
  if (!("mini" in when)) return before;
  const beats = [...stage.entries, ...(stage.flips ?? [])];
  return beats.find((b) => b.mini)?.at ?? before;
};

const inTurn = (
  ids: readonly LineId[],
  story: boolean,
): { id: LineId; cell: number }[] => {
  let cell = Number.NEGATIVE_INFINITY;
  return ids
    .map((id) => {
      cell = cellOf(LINES[id], cell, story);
      return { id, cell };
    })
    .sort((a, b) => a.cell - b.cell);
};

/** The story has no trial card, and only a deed gets an answer. */
const isHeard = ({ when }: Line, { story, marks }: Route): boolean => {
  if (typeof when === "string") return when !== "asked" || !story;
  if (!("reply" in when)) return true;
  return marks.includes(when.reply === "carried" ? "carried" : "answered");
};

/** Of the lines that come at the same moment a run hears one. Those with a name
 * for a moment are said one after the other. */
const momentOf = (id: LineId): string => {
  const { when }: Line = LINES[id];
  return typeof when === "string" && when !== "last"
    ? id
    : JSON.stringify(when);
};

const linesIn = (
  stage: StageScript,
  pilot: Archetype | null,
  route: Route,
): LineId[] => {
  const { story, marks, follows } = route;
  const told = {
    ...NO_MEMORY,
    ...{ story, follows },
    marks: Object.fromEntries(marks.map((m) => [m, null])),
  };
  const ids = (Object.keys(LINES) as LineId[]).filter(
    (id) =>
      LINES[id].stage.name === stage.name &&
      (!pilot || isFor(id, pilot)) &&
      isIn(id, story) &&
      isHeard(LINES[id], route),
  );
  const moments = Map.groupBy(ids, momentOf);
  return [...moments.values()].flatMap((up) => pick(up, told) ?? []);
};

/** What is told beside the lines of a chapter: a page, and the old recorder. */
const besides = (i: number): { id: Source; by: Said["by"]; cell: number }[] => {
  const pages = (Object.keys(PAGES) as PageId[])
    .filter((id) => PAGES[id].before === i)
    .map((id) => ({ id, by: "page" as const, cell: Number.NEGATIVE_INFINITY }));
  const recorder = CHAPTERS[i]?.recorder;
  return recorder
    ? [...pages, { id: recorder, by: "recorder", cell: RELAY_COMES }]
    : pages;
};

const textOf = (id: Source): string =>
  id in PAGES ? PAGES[id as PageId].text : LINES[id as LineId].text;

/** All that a run is told, from chapter 0 to the ending. A mark counts from the
 * first stage that can give it. A chapter starts with none. */
export const walk = (route: Route): Said[] => {
  const stages = [STAGE_ZERO, ...STAGES];
  return stages.flatMap((stage, n) => {
    const flown = route.story ? [stage] : stages.slice(0, n + 1);
    const marks = route.marks.filter((m) => flown.some(EARNED[m]));
    const hull = route.story ? CHAPTERS[n - 1]?.hull : route.hull;
    const pilot = n === 0 ? null : hull;
    const lines = inTurn(
      linesIn(stage, pilot, { ...route, marks }),
      route.story,
    ).map((l) => ({ ...l, by: LINES[l.id].by }));
    return [...(route.story && n > 0 ? besides(n - 1) : []), ...lines]
      .sort((a, b) => (a.cell < b.cell ? -1 : a.cell > b.cell ? 1 : 0))
      .map(({ id, by }) => ({
        ...{ id, by, pilot, stage: stage.name, text: textOf(id) },
        asked: id in LINES && LINES[id as LineId].when === "asked",
      }));
  });
};

/** The links of a line, unless it only comes from the recorder again. */
export const linksOf = ({ id, by }: Said): readonly Link[] =>
  by === "recorder" || by === "page" ? [] : (LINKS[id as LineId] ?? []);

/** Each link whose words were not said before, on this route. */
export const looseEnds = (said: readonly Said[]): string[] =>
  said.flatMap((line, i) =>
    linksOf(line)
      .filter(
        ({ from, own }) =>
          !said
            .slice(0, i)
            .some(
              (b) =>
                b.id in from && !b.asked && (!own || b.pilot === line.pilot),
            ),
      )
      .map(
        ({ says, from }) =>
          `${line.id}: nobody said before "${says}" what it leans on (${Object.keys(from).join(" or ")})`,
      ),
  );

/** Each link that quotes words which its lines do not have any more. */
export const wornLinks = (): string[] =>
  (Object.entries(LINKS) as [LineId, readonly Link[]][]).flatMap(
    ([id, links]) =>
      links.flatMap(({ says, from }) =>
        [[id, says] as const, ...Object.entries(from)]
          .filter(([of, words]) => !textOf(of as Source).includes(words))
          .map(
            ([of, words]) =>
              `${of} does not say "${words}" any more: read ${id} again ("${LINES[id].text}")`,
          ),
      ),
  );

/** The columns of docs/stages.md that quote the game. */
const QUOTES = [
  "Line",
  "Memo",
  "The recorder",
  "The new pilot",
  "The last words",
];

/** Each line that the tables of a document quote, and nobody says. */
export const strayQuotes = (doc: string): string[] => {
  const texts = new Set<string>(Object.values(LINES).map((l) => l.text));
  let columns: number[] = [];
  let inTable = false;
  return doc.split("\n").flatMap((row, n) => {
    const cells = row.split("|").map((c) => c.trim());
    const isRow = row.startsWith("|");
    if (isRow && !inTable)
      columns = cells.flatMap((c, i) => (QUOTES.includes(c) ? [i] : []));
    const quotes = isRow && inTable ? columns.map((i) => cells[i]) : [];
    inTable = isRow;
    return quotes
      .map((q) => q.replace(/ \([^)]*\)$/, ""))
      .filter((q) => /[.?]$/.test(q) && !texts.has(q))
      .map((q) => `docs/stages.md:${n + 1}: nobody says "${q}"`);
  });
};
