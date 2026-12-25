// Fly every stage with every hull and difficulty, and count the clears.
//
//   bun run sweep
//   bun run sweep --window=210x400    # any flag of playtest-stage.ts
//
// Run it before and after a change to the sim: one stage flown once says little.

import { availableParallelism } from "node:os";
import { ARCHETYPES, STAGES } from "~/world";

const flags = process.argv.slice(2);
const jobs = STAGES.flatMap((_, i) =>
  ARCHETYPES.flatMap((hull) =>
    ["easy", "normal", "hard"].map((tier) => ({ stage: i + 1, hull, tier })),
  ),
);

interface Tally {
  flown: number;
  clears: number;
  secs: number;
  kills: number;
}
/** Every empty stretch and boss phase of one stage, over all flights, and the
 * enemy shots that the pilot could not see start. */
interface Pace {
  blind: number;
  shots: number;
  gaps: Map<number, number[]>;
  phases: number[][];
}
const tallies = new Map<string, Tally>();
const paces = STAGES.map(
  (): Pace => ({
    blind: 0,
    shots: 0,
    gaps: new Map(),
    phases: [],
  }),
);
const NEAR = 60; // cells: gaps this close are one hole in the script

/** The second line of a scorecard: `… | boss[P1:7.2s …] | gaps[1174:4.9s]`. */
const pace = (stage: number, line: string) => {
  const of = paces[stage - 1];
  const { gaps, phases } = of;
  const [, blind, shots] = line.match(/blind (\d+)\/(\d+)/) ?? [];
  of.blind += Number(blind);
  of.shots += Number(shots);
  for (const [, n, secs] of line.matchAll(/P(\d):([\d.]+)s/g)) {
    phases[Number(n) - 1] ??= [];
    phases[Number(n) - 1].push(Number(secs));
  }
  for (const [, at, secs] of line.matchAll(/(\d+):([\d.]+)s(?=[ \]])/g)) {
    if (line.includes(`P${at}:${secs}s`)) continue;
    const place = Math.round(Number(at) / NEAR) * NEAR;
    gaps.set(place, [...(gaps.get(place) ?? []), Number(secs)]);
  }
};

const mean = (all: readonly number[]): string =>
  (all.reduce((a, b) => a + b, 0) / all.length).toFixed(1);

/** One scorecard line of playtest-stage.ts: `casual | CLEAR | 176.2s | …`. */
const count = (stage: number, line: string) => {
  const [, bot, outcome, secs] =
    line.match(/^(casual|skilled)\s*\|\s*(\w+)\s*\|\s*([\d.]+)s/) ?? [];
  if (line.startsWith("  pacing:")) pace(stage, line);
  if (!bot) return;
  const key = `stage ${stage} ${bot}`;
  const t = tallies.get(key) ?? { flown: 0, clears: 0, secs: 0, kills: 0 };
  tallies.set(key, {
    flown: t.flown + 1,
    clears: t.clears + (outcome === "CLEAR" ? 1 : 0),
    secs: t.secs + Number(secs),
    kills: t.kills + Number(line.match(/kills:\s*(\d+)/)?.[1]),
  });
};

await Promise.all(
  Array.from({ length: Math.max(1, availableParallelism() - 2) }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const { stage, hull, tier } = job;
      const out =
        await Bun.$`bun run scripts/playtest-stage.ts ${flags} --stage=${stage} --hull=${hull} --difficulty=${tier}`.text();
      for (const line of out.split("\n")) count(stage, line);
    }
  }),
);

if (tallies.size === 0) throw new Error("no scorecard line was read");
for (const [key, t] of [...tallies].sort(([a], [b]) => a.localeCompare(b)))
  console.log(
    `${key.padEnd(16)} clears ${String(t.clears).padStart(2)}/${t.flown}  mean ${Math.round(t.secs / t.flown)}s  kills ${Math.round(t.kills / t.flown)}`,
  );
paces.forEach(({ gaps, phases, blind, shots }, i) => {
  const holes = [...gaps]
    .sort(([a], [b]) => a - b)
    .map(([at, secs]) => `${at}: ${secs.length}x ${mean(secs)}s`);
  console.log(`stage ${i + 1} boss  ${phases.map(mean).join("s  ")}s`);
  console.log(`stage ${i + 1} blind ${blind} of ${shots} shots`);
  console.log(`stage ${i + 1} empty ${holes.join(" | ") || "nowhere"}`);
});
