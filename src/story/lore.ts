// The lore as a graph: who and what there is, and how they stand to each other.
// Each relation has its proof, the words of the game that tell it, so nothing is
// true here that no player can find. `/gallery#lore` draws it.
import type { HorrorId } from "~/hull/horrors";
import { CREATURES, PLACES, PREMISE } from "~/ui/creatures";
import { LINES, type LineId } from "~/ui/lines";
import { STAGES } from "~/world";
import { type Said, walk } from "./plot";

type Kind = "power" | "lock" | "ship" | "pilot" | "dead" | "servant" | "thing";

export interface Thing {
  readonly name: string;
  readonly kind: Kind;
  /** How deep it is, a row of DEPTHS, and its place from left to right, 0 to 5. */
  readonly at: readonly [depth: number, across: number];
  readonly what: string;
}

/** From the top of the picture to its end, as the pilots go. */
export const DEPTHS = ["Orbit", ...STAGES.map((s) => s.name), "Under it all"];

export const THINGS = {
  home: {
    name: "Home",
    kind: "power",
    at: [0, 1],
    what: "Real command, on a good radio. It hears the first ship, and then nobody until the end.",
  },
  fleets: {
    name: "The four fleets",
    kind: "dead",
    at: [0, 3],
    what: "They came for the light and died over it.",
  },
  control: {
    name: "CONTROL",
    kind: "power",
    at: [2, 0],
    what: "Nyarlathotep. It wears the radio of home and gives the orders.",
  },
  valkyrie: {
    name: "Valkyrie-01",
    kind: "ship",
    at: [1, 1],
    what: "The first ship to reach the ice, flown in chapter 0.",
  },
  seraph: {
    name: "The Seraph",
    kind: "lock",
    at: [1, 2],
    what: "The first lock. It watches.",
  },
  patrol: {
    name: "The lost patrol",
    kind: "dead",
    at: [1, 3],
    what: "The wing of the Fighter, in the halfway fight.",
  },
  fighter: {
    name: "The Fighter",
    kind: "pilot",
    at: [1, 4],
    what: "Came back for the wing. Stays at the first lock.",
  },
  bones: {
    name: "The bones",
    kind: "dead",
    at: [1, 5],
    what: "The first thing that CONTROL does not want looked at.",
  },
  hyperion: {
    name: "Hyperion-02",
    kind: "ship",
    at: [2, 1],
    what: "The second ship.",
  },
  dreamer: {
    name: "The Dreamer",
    kind: "lock",
    at: [2, 2],
    what: "The second lock. It sings.",
  },
  dagon: {
    name: "Father Dagon",
    kind: "servant",
    at: [2, 3],
    what: "The mini-boss of stage 2.",
  },
  heavy: {
    name: "The Heavy",
    kind: "pilot",
    at: [2, 4],
    what: "Keeps one seat empty. Stays at the second lock.",
  },
  recorder: {
    name: "The recorder",
    kind: "thing",
    at: [2.5, 5],
    what: "One recorder in four hands. Its memos count from one to eleven.",
  },
  three: {
    name: "Number three",
    kind: "ship",
    at: [3, 1],
    what: "NEMESIS-03, a ship that never was.",
  },
  elder: {
    name: "The Elder",
    kind: "lock",
    at: [3, 2],
    what: "The third lock. It has no voice, so it borrows one.",
  },
  squadron: {
    name: "The last squadron",
    kind: "dead",
    at: [3, 3],
    what: "The halfway fight of stage 3.",
  },
  interceptor: {
    name: "The Interceptor",
    kind: "pilot",
    at: [3, 4],
    what: "Counts everything. Stays at the third lock.",
  },
  hound: {
    name: "The Hound",
    kind: "servant",
    at: [3, 5],
    what: "The mini-boss of stage 3.",
  },
  cores: {
    name: "The cores",
    kind: "thing",
    at: [3, 0],
    what: "What makes the gun grow, and the pilot fit to break a lock.",
  },
  gates: {
    name: "Elder gates and signs",
    kind: "thing",
    at: [4, 0],
    what: "Work of somebody older, in each stage.",
  },
  gaunt: {
    name: "The night-gaunt",
    kind: "servant",
    at: [4, 1],
    what: "It comes to a pilot who takes a sign.",
  },
  piper: {
    name: "The Piper",
    kind: "servant",
    at: [4, 3],
    what: "The mini-boss of stage 4.",
  },
  scout: {
    name: "The Scout",
    kind: "pilot",
    at: [4, 4],
    what: "Afraid. Understands, and stays on purpose.",
  },
  migo: {
    name: "The Mi-Go",
    kind: "servant",
    at: [1, 0],
    what: "The mini-boss of stage 1.",
  },
  sleeper: {
    name: "Ganymede",
    kind: "power",
    at: [5, 2],
    what: "A thing asleep, not a moon.",
  },
} as const satisfies Record<string, Thing>;
export type ThingId = keyof typeof THINGS;

type PlaceName = "Elder gate";
/** A line, a text of the codex, or the words under the name of a stage. */
export type ProofId =
  | LineId
  | `codex:${HorrorId | PlaceName | "premise"}`
  | `stage:${number}`;

export interface Relation {
  readonly from: ThingId;
  /** Reads as a sentence between the two names. */
  readonly does: string;
  readonly to: ThingId;
  readonly proof: Partial<Record<ProofId, string>>;
}

const is = (
  from: ThingId,
  does: string,
  to: ThingId,
  proof: Relation["proof"],
): Relation => ({ from, does, to, proof });

export const RELATIONS: readonly Relation[] = [
  is("home", "sent", "valkyrie", {
    "zero-hear": "Valkyrie one, we hear you.",
  }),
  is("home", "hears, at the end,", "scout", {
    "relay-end-home": "We hear you.",
  }),
  is("control", "answers as number one to", "home", {
    "zero-light": "Valkyrie one to home.",
    "relay-scout-mask-2": "I have a thousand masks.",
  }),
  is("control", "leads to the door", "valkyrie", {
    "zero-door": "There is a door. Break it.",
  }),

  is("seraph", "took and wears", "valkyrie", {
    "zero-seraph": "Be not afraid, child.",
    "approach-seraph-1": "Be not afraid, child.",
    "approach-boss": "That was one of ours.",
    "codex:seraph": "It still answers to its callsign.",
  }),
  is("dreamer", "wears", "hyperion", {
    "relay-heavy-open": "Hyperion two is alive.",
    "codex:dreamer": "Its last report was a lullaby.",
  }),
  is("hyperion", "was sent to find", "valkyrie", {
    "codex:dreamer": "Sent to find the first.",
  }),
  is("elder", "wears the number of", "three", {
    "core-memo-10": "No fleet ever launched a number three.",
    "codex:elder": "No fleet ever launched a ship with this number.",
  }),
  is("elder", "takes the voice of", "interceptor", {
    "core-memo-9": "I did not record memo eight.",
    "relay-interceptor-last": "It had my voice.",
  }),
  is("elder", "speaks on", "recorder", {
    "core-memo-8": "Do not break the last one.",
    "relay-scout-lock": "I am the lock.",
  }),

  is("seraph", "watches over", "sleeper", {
    "approach-seraph-3": "We burn to keep it in the dark.",
    "approach-seraph-4": "Now nobody is watching.",
    "end-1": "The three were locks.",
  }),
  is("dreamer", "sings to", "sleeper", {
    "trench-dreamer-0": "It is asleep.",
    "trench-dreamer-3": "If I stop, it remembers.",
    "end-1": "The three were locks.",
  }),
  is("elder", "locks in", "sleeper", {
    "core-elder-2": "nothing holds it",
    "core-elder-3": "I am the lock.",
    "end-1": "The three were locks.",
  }),
  is("dagon", "holds the water still for", "sleeper", {
    "codex:dagon": "He holds it still for the one that sleeps.",
  }),
  is("piper", "plays to keep asleep", "sleeper", {
    "codex:piper": "It plays so that something does not wake.",
  }),
  is("gates", "keep shut the way to", "sleeper", {
    "codex:Elder gate": "Someone built these to keep the way shut",
  }),
  is("gaunt", "serves who takes", "gates", {
    "codex:nightgaunt": "It serves whoever takes its sign",
  }),
  is("control", "wants awake", "sleeper", {
    "court-mask-4": "Thank you. It is awake.",
  }),

  is("control", "promises the wing to", "fighter", {
    "relay-fighter-open": "Your wing is down there.",
  }),
  is("control", "promises the friend to", "heavy", {
    "relay-heavy-open": "Hyperion two is alive.",
  }),
  is("control", "promises number three to", "interceptor", {
    "relay-interceptor-open": "Number three is down there.",
  }),
  is("control", "promises a way out to", "scout", {
    "relay-scout-open": "The way out is down.",
  }),
  is("control", "praises the growth by", "cores", {
    "trench-clear": "You are growing well.",
    "court-grown": "You have grown enough.",
  }),
  is("control", "hurries the pilot past", "bones", {
    "approach-bones": "Do not stop for the bones.",
  }),
  is("control", "writes off", "patrol", {
    "approach-patrol": "They were lost before you came.",
  }),
  is("control", "plays down", "migo", {
    "approach-mi-go": "Do not mind that one.",
  }),
  is("control", "hides the reason of", "squadron", {
    "core-squadron": "Do not ask why.",
  }),

  is("fighter", "came back for", "patrol", {
    "relay-fighter-alone-2": "what I left down there",
    "relay-fighter-last": "My wing is here.",
    "approach-memo-3": "That patrol flew our formation.",
  }),
  is("fighter", "breaks", "seraph", { "approach-clear": "One is open." }),
  is("heavy", "keeps a seat for the crew of", "hyperion", {
    "trench-alone-heavy": "Somebody is coming home.",
    "relay-heavy-last": "Nobody is coming home.",
  }),
  is("heavy", "breaks", "dreamer", { "trench-clear": "Two are open." }),
  is("interceptor", "hunts", "three", {
    "relay-interceptor-last": "I found number three.",
  }),
  is("interceptor", "breaks", "elder", { "core-clear": "It is open." }),
  is("scout", "kills, as it wishes,", "control", {
    "court-mask-4": "Thank you.",
  }),
  is("scout", "holds shut the door on", "sleeper", {
    "relay-end-3": "Somebody has to hold it shut.",
  }),

  is("fighter", "starts", "recorder", {
    "approach-memo-1": "Memo one. This is number four.",
  }),
  is("heavy", "finds", "recorder", {
    "relay-heavy-recorder": "This recorder says number four.",
  }),
  is("interceptor", "finds", "recorder", {
    "relay-interceptor-recorder": "So were the last two.",
  }),
  is("scout", "finds", "recorder", {
    "relay-scout-recorder": "They were all number four.",
  }),

  is("fleets", "fight over the light of", "sleeper", {
    "codex:premise": "Four fleets came to fight over that light.",
  }),
  is("sleeper", "grew over", "fleets", {
    "codex:premise": "The ones that stayed too long were grown over.",
  }),
  is("bones", "are what is left of", "fleets", {
    "stage:0": "The first fleets died here.",
  }),
  is("squadron", "came to stop", "interceptor", {
    "core-squadron": "They came to stop you.",
  }),
  is("hound", "knows", "interceptor", {
    "core-hound": "It knows me.",
    "codex:hound": "It has your scent",
  }),
  is("migo", "collects from the dead of", "fleets", {
    "codex:migo": "It collects what pilots leave behind",
  }),
];

export const isLine = (id: ProofId): id is LineId => id in LINES;

const CODEX: Readonly<Record<string, string>> = {
  premise: PREMISE,
  ...Object.fromEntries(PLACES.map((p) => [p.name, p.note])),
  ...Object.fromEntries(
    Object.entries(CREATURES).map(([id, { note }]) => [id, note]),
  ),
};

/** All the words of a proof, or nothing if the game has it no more. */
export const wordsOf = (id: ProofId): string => {
  if (isLine(id)) return LINES[id].text;
  const [, name] = id.split(":");
  return id.startsWith("codex:")
    ? (CODEX[name] ?? "")
    : (STAGES[Number(name)]?.subtitle ?? "");
};

export const proofsOf = ({ proof }: Relation): [ProofId, string][] =>
  Object.entries(proof) as [ProofId, string][];

/** Each proof whose words the game does not say any more. */
export const wornProofs = (): string[] =>
  RELATIONS.flatMap((r) =>
    proofsOf(r)
      .filter(([id, words]) => !wordsOf(id).includes(words))
      .map(
        ([id, words]) =>
          `"${r.from} ${r.does} ${r.to}" leans on ${id}, which does not say "${words}"`,
      ),
  );

/** In which chapter a pilot without marks hears each line: 0 for the first ship,
 * then one for each stage. The stage mode is flown in the Fighter. */
const heardIn = (story: boolean): ReadonlyMap<string, number> => {
  const said = walk({ story, hull: "fighter", marks: [], follows: false });
  const places = [...new Set(said.map((l: Said) => l.stage))];
  return new Map(
    said.toReversed().map((l) => [l.id, places.indexOf(l.stage)] as const),
  );
};
const HEARD = { story: heardIn(true), stage: heardIn(false) };
export type Mode = keyof typeof HEARD;

/** The chapter that tells it in this mode, or null. What is only written can be
 * read at any time. */
export const toldIn = (id: ProofId, mode: Mode): number | null =>
  isLine(id) ? (HEARD[mode].get(id) ?? null) : 0;

/** How sure can a player of this mode be of it, as far down as this chapter? */
export const knownBy = (
  relation: Relation,
  mode: Mode,
  chapter: number,
): "told" | "written" | "unknown" => {
  const known = proofsOf(relation).filter(
    ([id]) => (toldIn(id, mode) ?? Infinity) <= chapter,
  );
  if (known.some(([id]) => isLine(id))) return "told";
  return known.length > 0 ? "written" : "unknown";
};
