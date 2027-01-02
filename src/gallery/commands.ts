// Every place in the gallery and every action on it, once. The keyboard, the
// palette and the sheet of keys all read this list, so a key shown is always
// the key that works.

import { hasWords } from "@ganymede/ui/lib/utils";
import { THINGS, type ThingId } from "~/story/lore";
import { EXHIBITS, type Exhibit } from "./exhibits";
import { FLIGHTS } from "./flights";

/** Something to open: its id is its hash. */
export type Place = Pick<Exhibit, "id" | "group" | "name">;

export const ALL: readonly Exhibit[] = [...EXHIBITS, ...FLIGHTS];

/** What the list on the page holds, in its order. */
export const PLACES: readonly Place[] = [
  { id: "lore", group: "Story", name: "Lore" },
  ...[...Map.groupBy(ALL, (e) => e.group).values()].flat(),
];

const CARDS: readonly Place[] = (Object.keys(THINGS) as ThingId[]).map(
  (id) => ({ id: `lore/${id}`, group: "Lore", name: THINGS[id].name }),
);

export const matching = (query: string): readonly Place[] =>
  PLACES.filter((p) => hasWords(`${p.group} ${p.name} ${p.id}`, query));

/** The place `by` steps from `id`, round the ends of the list. */
export const stepFrom = (
  list: readonly Place[],
  id: string,
  by: 1 | -1,
): Place | undefined => {
  const at = list.findIndex((p) => p.id === id);
  // From outside the list, the first step goes to its near end.
  return at < 0 ? list.at(by > 0 ? 0 : -1) : list.at((at + by) % list.length);
};

/** The first place of the group `by` groups from that of `id`. */
export const groupFrom = (
  list: readonly Place[],
  id: string,
  by: 1 | -1,
): Place | undefined => {
  const firsts = list.filter((p, i) => p.group !== list[i - 1]?.group);
  const group = list.find((p) => p.id === id)?.group;
  const mine = firsts.find((p) => p.group === group);
  return stepFrom(firsts, mine?.id ?? "", by);
};

export interface Command {
  readonly id: string;
  readonly group: string;
  readonly label: string;
  /** Chords that run it, the one to show first. */
  readonly keys?: readonly string[];
  /** Works while typing in a field too. */
  readonly always?: boolean;
  /** Runs again while the key is down. */
  readonly repeats?: boolean;
  readonly off?: boolean;
  readonly run: () => void;
}

/** What is open, as far as the commands need to know. */
export interface Scene {
  readonly lore: boolean;
  /** What the dial of this place sets, if it has one. */
  readonly dial: string | undefined;
  readonly hittable: boolean;
  readonly paused: boolean;
}

export interface Acts {
  go(id: string): void;
  step(by: 1 | -1): void;
  stepGroup(by: 1 | -1): void;
  stepDial(by: 1 | -1): void;
  stepZoom(by: 1 | -1): void;
  play(): void;
  hit(): void;
  reset(): void;
  find(): void;
  filter(): void;
  help(): void;
}

const GO = "Go";
const VIEW = "View";

const moves = (acts: Acts, arrows: (...keys: string[]) => string[]) => [
  {
    id: "next",
    group: GO,
    label: "Next",
    keys: [...arrows("arrowdown"), "j"],
    repeats: true,
    run: () => acts.step(1),
  },
  {
    id: "previous",
    group: GO,
    label: "Previous",
    keys: [...arrows("arrowup"), "k"],
    repeats: true,
    run: () => acts.step(-1),
  },
  {
    id: "next-group",
    group: GO,
    label: "Next group",
    keys: [...arrows("shift+arrowdown"), "shift+j"],
    run: () => acts.stepGroup(1),
  },
  {
    id: "previous-group",
    group: GO,
    label: "Previous group",
    keys: [...arrows("shift+arrowup"), "shift+k"],
    run: () => acts.stepGroup(-1),
  },
];

const views = (
  { lore, dial, hittable, paused }: Scene,
  acts: Acts,
  arrows: (...keys: string[]) => string[],
): Command[] => [
  {
    id: "play",
    group: VIEW,
    label: paused ? "Play" : "Pause",
    keys: ["space"],
    off: lore,
    run: acts.play,
  },
  {
    id: "hit",
    group: VIEW,
    label: "Hit",
    keys: ["h"],
    off: !hittable,
    run: acts.hit,
  },
  {
    id: "dial-up",
    group: VIEW,
    label: `${dial ?? "Dial"}: one step up`,
    keys: [...arrows("arrowright"), "]"],
    repeats: true,
    off: !dial,
    run: () => acts.stepDial(1),
  },
  {
    id: "dial-down",
    group: VIEW,
    label: `${dial ?? "Dial"}: one step down`,
    keys: [...arrows("arrowleft"), "["],
    repeats: true,
    off: !dial,
    run: () => acts.stepDial(-1),
  },
  {
    id: "zoom-in",
    group: VIEW,
    label: "Zoom in",
    keys: ["+", "="],
    repeats: true,
    off: lore,
    run: () => acts.stepZoom(1),
  },
  {
    id: "zoom-out",
    group: VIEW,
    label: "Zoom out",
    keys: ["-"],
    repeats: true,
    off: lore,
    run: () => acts.stepZoom(-1),
  },
  {
    id: "reset",
    group: VIEW,
    label: "Reset the view",
    keys: ["0", "home"],
    off: lore,
    run: acts.reset,
  },
];

/** What the keys do here. */
export const commandsFor = (scene: Scene, acts: Acts): readonly Command[] => {
  // The text of the lore scrolls with the arrows.
  const arrows = (...keys: string[]) => (scene.lore ? [] : keys);
  return [
    {
      id: "find",
      group: GO,
      label: "Find anything",
      keys: ["mod+k"],
      always: true,
      run: acts.find,
    },
    {
      id: "filter",
      group: GO,
      label: "Filter the list",
      keys: ["/"],
      run: acts.filter,
    },
    ...moves(acts, arrows),
    ...views(scene, acts, arrows),
    {
      id: "help",
      group: GO,
      label: "Show the keys",
      keys: ["?"],
      run: acts.help,
    },
  ];
};

/** What the palette finds. The places go first: on a phone it is the list. */
export const findable = (
  commands: readonly Command[],
  go: Acts["go"],
): readonly Command[] => [
  ...[...PLACES, ...CARDS].map(({ id, group, name }) => ({
    id,
    group,
    label: name,
    run: () => go(id),
  })),
  ...commands.filter((c) => !c.off && c.id !== "find" && c.id !== "filter"),
];
