// The language of the chimes: one sound for one meaning, all in one scale.
import { expect, test } from "bun:test";
import { CHIMES } from "~/runtime/audio";
import { CHIME_FOR } from "~/runtime/juice";
import type { Cue } from "~/runtime/rewards";

const LOSSES: readonly Cue["kind"][] = [
  "life",
  "chainLost",
  "lowHull",
  "called",
];

test("no loss shares a sound with a gain, and no two cues share one", () => {
  const cues = Object.keys(CHIME_FOR) as Cue["kind"][];
  const idsOf = (loss: boolean) =>
    cues.filter((c) => LOSSES.includes(c) === loss).map((c) => CHIME_FOR[c]);
  expect(idsOf(true)).toHaveLength(LOSSES.length);
  for (const id of idsOf(false)) expect(idsOf(true)).not.toContain(id);
  expect(new Set(Object.values(CHIME_FOR)).size).toBe(cues.length);
  // The same notes under two names would still be one sound.
  const tunes = Object.values(CHIME_FOR).map((id) => String(CHIMES[id].notes));
  expect(new Set(tunes).size).toBe(tunes.length);
});

test("each chime is in A minor", () => {
  const scale = [0, 2, 3, 5, 7, 8, 10];
  for (const [id, { notes }] of Object.entries(CHIMES)) {
    const off = notes.filter((n) => !scale.includes(((n % 12) + 12) % 12));
    expect({ id, off }).toEqual({ id, off: [] });
  }
});
