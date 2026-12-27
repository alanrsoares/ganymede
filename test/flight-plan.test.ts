import { expect, test } from "bun:test";
import type { Kv } from "~/drydock/env";
import { planInShort } from "~/ui/arcade-lobby";
import { type FlightPlan, flyable, keepPlan, keptPlan } from "~/ui/flightPlan";
import { STAGE_ONE, STAGE_THREE } from "~/world";

const storing = (text: string | null = null): Kv => {
  let kept = text;
  return {
    getItem: () => kept,
    setItem: (_, value) => {
      kept = value;
    },
  };
};

const FIRST: FlightPlan = {
  hull: "fighter",
  shape: "stage",
  stage: STAGE_ONE,
  difficulty: "normal",
};
const DEEP: FlightPlan = {
  hull: "heavy",
  shape: "stage",
  stage: STAGE_THREE,
  difficulty: "hard",
};

test("the lobby opens on the last plan", () => {
  const storage = storing();
  expect(keptPlan(storage)).toEqual(FIRST);
  for (const plan of [DEEP, { ...DEEP, shape: "arena" } as const]) {
    keepPlan(plan, storage);
    expect(keptPlan(storage)).toEqual(plan);
  }
});

test("a full storage costs the memory of the lobby, and not the run", () => {
  const setItem = () => {
    throw new Error("full");
  };
  expect(() => keepPlan(DEEP, { ...storing(), setItem })).not.toThrow();
});

test("a part of a plan that does not read is that of a new player", () => {
  for (const bad of ["{", "null", "7", "[]", '"plan"'])
    expect(keptPlan(storing(bad))).toEqual(FIRST);
  const part = { hull: "raft", shape: "stage", stage: "Europa" };
  const text = JSON.stringify({ ...part, difficulty: "hard" });
  expect(keptPlan(storing(text))).toEqual({ ...FIRST, difficulty: "hard" });
});

test("a plan has a difficulty that its shape can be flown at", () => {
  const endless = { ...DEEP, shape: "arena", difficulty: "endless" } as const;
  expect(flyable(endless)).toEqual(endless);
  expect(flyable({ ...endless, shape: "stage" }).difficulty).toBe("normal");
  expect(flyable({ ...DEEP, shape: "daily" }).difficulty).toBe("normal");
});

test("a phone reads the plan in a few words", () => {
  expect(planInShort(DEEP)).toBe("Stage 3 · Hard");
  const endless = { ...DEEP, shape: "arena", difficulty: "endless" } as const;
  expect(planInShort(endless)).toBe("Arena · Endless");
  expect(planInShort({ ...DEEP, shape: "daily" })).toBe("Daily");
});
