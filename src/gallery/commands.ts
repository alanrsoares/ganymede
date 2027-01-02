// Every place in the gallery and every action on it, once: the keys, the
// buttons and the palette all read them (src/workbench/commands.ts).

import { hasWords } from "@ganymede/ui/lib/utils";
import { THINGS, type ThingId } from "~/story/lore";
import {
  type Command,
  type Sheet,
  sheetCommands,
  viewCommands,
} from "~/workbench/commands";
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
  zoom(factor: number): void;
  play(): void;
  hit(): void;
  home(): void;
  filter(): void;
  show(next: (now: Sheet) => Sheet): void;
}

type Arrows = (...keys: string[]) => string[];

const moves = (acts: Acts, arrows: Arrows): readonly Command[] => [
  {
    id: "filter",
    group: "Go",
    label: "Filter the list",
    keys: ["/"],
    run: acts.filter,
  },
  {
    id: "next",
    group: "Go",
    label: "Next",
    keys: [...arrows("arrowdown"), "j"],
    repeats: true,
    run: () => acts.step(1),
  },
  {
    id: "previous",
    group: "Go",
    label: "Previous",
    keys: [...arrows("arrowup"), "k"],
    repeats: true,
    run: () => acts.step(-1),
  },
  {
    id: "next-group",
    group: "Go",
    label: "Next group",
    keys: [...arrows("shift+arrowdown"), "shift+j"],
    run: () => acts.stepGroup(1),
  },
  {
    id: "previous-group",
    group: "Go",
    label: "Previous group",
    keys: [...arrows("shift+arrowup"), "shift+k"],
    run: () => acts.stepGroup(-1),
  },
];

const changes = (
  { dial, hittable }: Scene,
  acts: Acts,
  arrows: Arrows,
): readonly Command[] => [
  {
    id: "hit",
    group: "View",
    label: "Hit",
    keys: ["h"],
    enabled: () => hittable,
    run: acts.hit,
  },
  {
    id: "dial-up",
    group: "View",
    label: `${dial ?? "Dial"}: one step up`,
    keys: [...arrows("arrowright"), "]"],
    repeats: true,
    enabled: () => !!dial,
    run: () => acts.stepDial(1),
  },
  {
    id: "dial-down",
    group: "View",
    label: `${dial ?? "Dial"}: one step down`,
    keys: [...arrows("arrowleft"), "["],
    repeats: true,
    enabled: () => !!dial,
    run: () => acts.stepDial(-1),
  },
];

/** What the keys do here. */
export const commandsFor = (scene: Scene, acts: Acts): readonly Command[] => {
  // The text of the lore scrolls with the arrows.
  const arrows: Arrows = (...keys) => (scene.lore ? [] : keys);
  return [
    ...sheetCommands("Go", acts.show),
    ...moves(acts, arrows),
    ...viewCommands({
      playing: () => !scene.paused,
      play: acts.play,
      home: acts.home,
      zoom: acts.zoom,
      enabled: () => !scene.lore,
    }),
    ...changes(scene, acts, arrows),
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
  ...commands.filter((c) => c.id !== "filter"),
];
