// The lore says nothing that the game does not (src/story/lore.ts).
import { expect, test } from "bun:test";
import { hashOf, isLore, viewOf } from "~/gallery/lore";
import {
  DEPTHS,
  knownBy,
  RELATIONS,
  THINGS,
  type ThingId,
  wornProofs,
} from "~/story/lore";

test("the game still says what each relation leans on", () => {
  expect(wornProofs()).toEqual([]);
});

test("each thing has a relation and a place of its own", () => {
  const tied = new Set(RELATIONS.flatMap((r) => [r.from, r.to]));
  const ids = Object.keys(THINGS) as ThingId[];
  expect(ids.filter((id) => !tied.has(id))).toEqual([]);
  const places = ids.map((id) => THINGS[id].at.join());
  expect(new Set(places).size).toBe(ids.length);
  for (const id of ids) expect(THINGS[id].at[0]).toBeLessThan(DEPTHS.length);
});

test("a player knows more with each chapter, and the modes differ", () => {
  const find = (from: ThingId, to: ThingId) => {
    const found = RELATIONS.find((r) => r.from === from && r.to === to);
    if (!found) throw new Error(`${from} ${to}`);
    return found;
  };
  const wing = find("control", "fighter");
  expect(knownBy(wing, "story", 0)).toBe("unknown");
  expect(knownBy(wing, "story", 1)).toBe("told");
  expect(knownBy(wing, "stage", 4)).toBe("unknown");
  expect(knownBy(find("dagon", "sleeper"), "story", 4)).toBe("written");
  // The relay tells all that is told at all.
  expect(RELATIONS.filter((r) => knownBy(r, "story", 4) === "unknown")).toEqual(
    [],
  );
});

test("the address of the map keeps what it shows", () => {
  const view = { picked: "elder", mode: "stage", chapter: 3 } as const;
  expect(viewOf(hashOf(view))).toEqual(view);
  const all = { picked: null, mode: "story", chapter: 4 } as const;
  expect(viewOf("#lore")).toEqual(all);
  expect(viewOf(hashOf(all))).toEqual(all);
  expect(viewOf("#lore/nobody/x/9")).toEqual(all);
  expect([isLore("#lore/elder"), isLore("#lorenzo")]).toEqual([true, false]);
});
