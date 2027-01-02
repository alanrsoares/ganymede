import { describe, expect, test } from "bun:test";
import {
  type Acts,
  commandsFor,
  findable,
  groupFrom,
  matching,
  PLACES,
  type Scene,
  stepFrom,
} from "~/gallery/commands";
import { isEnabled } from "~/workbench/commands";

const scene: Scene = {
  lore: false,
  dial: "Form",
  hittable: true,
  paused: false,
};
const nothing = () => {};
const acts: Acts = {
  go: nothing,
  step: nothing,
  stepGroup: nothing,
  stepDial: nothing,
  zoom: nothing,
  play: nothing,
  hit: nothing,
  home: nothing,
  filter: nothing,
  show: nothing,
};
const ids = (query: string) => matching(query).map((p) => p.id);

describe("gallery commands", () => {
  test("no two share an id or a key", () => {
    const commands = commandsFor(scene, acts);
    const all = findable(commands, nothing).map((c) => c.id);
    const keys = commands.flatMap((c) => c.keys ?? []);
    expect(new Set(all).size).toBe(all.length);
    expect(new Set(keys).size).toBe(keys.length);
  });

  test("the lore keeps the arrows, to scroll its text", () => {
    const keys = commandsFor({ ...scene, lore: true }, acts).flatMap(
      (c) => c.keys ?? [],
    );
    expect(keys).toContain("j");
    expect(keys.filter((k) => k.includes("arrow"))).toEqual([]);
  });

  test("the palette leaves out what does nothing here", () => {
    const found = (s: Scene) =>
      findable(commandsFor(s, acts), nothing)
        .filter(isEnabled)
        .map((c) => c.id);
    expect(found(scene)).toContain("hit");
    expect(found({ ...scene, hittable: false })).not.toContain("hit");
  });
});

describe("the list", () => {
  test("is found by any words, in any order", () => {
    expect(ids("maw gun")).toEqual(["gun-maw"]);
    expect(ids("DARK young")).toEqual(["darkyoung"]);
    expect(ids("darkyoung")).toEqual(["darkyoung"]);
    expect(ids("no such thing")).toEqual([]);
    expect(ids(" ")).toHaveLength(PLACES.length);
  });

  test("goes round its ends, and into a filter from outside", () => {
    const first = PLACES[0].id;
    const last = PLACES[PLACES.length - 1].id;
    expect(stepFrom(PLACES, first, -1)?.id).toBe(last);
    expect(stepFrom(PLACES, last, 1)?.id).toBe(first);
    const hounds = matching("hound");
    expect(stepFrom(hounds, "scout", 1)).toBe(hounds[0]);
    expect(stepFrom([], "scout", 1)).toBeUndefined();
  });

  test("goes to the first of the next group", () => {
    expect(groupFrom(PLACES, "heavy", 1)?.id).toBe("pilot-scout");
    expect(groupFrom(PLACES, "pilot-storm", -1)?.id).toBe("scout");
    expect(groupFrom(PLACES, "scout", -1)?.id).toBe("lore");
  });
});
