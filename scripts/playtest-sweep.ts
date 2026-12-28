// Fly every stage with every hull, path and difficulty, and count the clears.
//
//   bun run sweep
//   bun run sweep --window=210x400    # any flag of playtest-stage.ts
//   bun run sweep --stage=4           # one stage, while you tune it
//   bun run sweep --seeds=7,8,9       # three times the flights, for a close call
//   bun run sweep --on=<ssh host>     # on another machine, so this one stays free
//
// Run it before and after a change to the sim: one stage flown once says little.
// "center-hold" holds fire and never steers, so it should not come far.

import { availableParallelism } from "node:os";
import { ARCHETYPES, PATHS, pathsOf, STAGES } from "~/world";
import { runOn } from "./lib/remote";

const args = process.argv.slice(2);
const host = args.find((a) => a.startsWith("--on="))?.slice(5);
if (host) {
  const rest = args.filter((a) => !a.startsWith("--on="));
  process.exit(await runOn(host, "scripts/playtest-sweep.ts", rest));
}
const only = args.find((a) => a.startsWith("--stage="))?.slice(8);
const seeds = args.find((a) => a.startsWith("--seeds="))?.slice(8) ?? "7";
const flags = args.filter((a) => !/^--(stage|seeds)=/.test(a));
// A stage before the choice is the same flight on both paths.
const jobs = STAGES.flatMap(({ choice }, i) =>
  (only && Number(only) !== i + 1 ? [] : ARCHETYPES).flatMap((hull) =>
    (choice === undefined ? [null] : pathsOf(hull)).flatMap((path) =>
      ["easy", "normal", "hard"].flatMap((tier) =>
        seeds
          .split(",")
          .map((seed) => ({ stage: i + 1, hull, path, tier, seed })),
      ),
    ),
  ),
);

interface Tally {
  flown: number;
  clears: number;
  secs: number;
  kills: number;
  /** Lives lost before the halfway fight, in it, after it, and to the boss. */
  lost: readonly number[];
}
/** Every empty stretch and boss phase of one stage, over all flights, and the
 * enemy shots that the pilot could not see start. */
interface Pace {
  blind: number;
  shots: number;
  gaps: Map<number, number[]>;
  phases: number[][];
  fights: number[];
  /** Seconds of each fight with a mini-boss, and did it fall? */
  minis: { bot: string; secs: number; fell: boolean }[];
  /** Each flight past the lost patrol: did it leave all of them alive? */
  mercy: { bot: string; all: boolean }[];
  /** Deaths of each bot that steers, by place, and by what killed it there. */
  died: Record<string, Map<string, Map<string, number>>>;
}
const tallies = new Map<string, Tally>();
/** Clears of each bot that steers, by stage and by gun. */
const guns = new Map<string, { flown: number; clears: number }>();
const paces = STAGES.map(
  (): Pace => ({
    blind: 0,
    shots: 0,
    gaps: new Map(),
    phases: [],
    fights: [],
    minis: [],
    mercy: [],
    died: { casual: new Map(), skilled: new Map() },
  }),
);
const NEAR = 60; // cells: gaps this close are one hole in the script

/** `1020/ring P4/burst M1/ice`: cells flown, or the phase of the boss or of the
 * mini-boss, and the attack. */
const deaths = (died: Pace["died"][string], places: string) => {
  for (const death of places.split(" ").filter(Boolean)) {
    const [at, by] = death.split("/");
    const cells = Math.round(Number(at) / NEAR) * NEAR;
    const place = /^[MP]/.test(at) ? at : `${cells}`;
    const here = died.get(place) ?? new Map<string, number>();
    died.set(place, here.set(by, (here.get(by) ?? 0) + 1));
  }
};

/** `840: 53 (burst 40, touch 13)` */
const placeLine = ([at, by]: [string, Map<string, number>]): string => {
  const causes = [...by].sort(([, a], [, b]) => b - a);
  const all = causes.reduce((sum, [, n]) => sum + n, 0);
  return `${at}: ${all} (${causes.map((c) => c.join(" ")).join(", ")})`;
};

/** `spared 7/8`: how many of the lost patrol a flight left alive. */
const mercies = (stage: number, line: string, bot: string) => {
  const [, left, all] = line.match(/spared (\d+)\/(\d+)/) ?? [];
  if (all) paces[stage - 1].mercy.push({ bot, all: left === all });
};

/** `mini 12.1+9.8s fell`: the two forms of a mini-boss. */
const mini = (stage: number, line: string, bot: string) => {
  const [, forms, end] = line.match(/mini ([\d.+]+)s (fell|left)/) ?? [];
  if (!forms) return;
  const secs = forms.split("+").reduce((sum, s) => sum + Number(s), 0);
  paces[stage - 1].minis.push({ bot, secs, fell: end === "fell" });
};

/** The second line of a scorecard: `… | boss[P1:7.2s …] | gaps[1174:4.9s]`. */
const pace = (stage: number, line: string, bot: string) => {
  const of = paces[stage - 1];
  const died = of.died[bot];
  if (died) deaths(died, line.match(/died\[(.*?)\]/)?.[1] ?? "");
  const { gaps, phases, fights } = of;
  const [, blind, shots] = line.match(/blind (\d+)\/(\d+)/) ?? [];
  of.blind += Number(blind);
  of.shots += Number(shots);
  const fight = Number(line.match(/fight ([\d.]+)s/)?.[1]);
  if (fight > 0) fights.push(fight);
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

/** The two lines of one scorecard: `casual | CLEAR | 176.2s | …` and its pace. */
const count = (stage: number, gun: string, line: string, pacing: string) => {
  const [, bot, outcome, secs] =
    line.match(/^(\S+)\s*\|\s*(\w+)\s*\|\s*([\d.]+)s/) ?? [];
  pace(stage, pacing, bot);
  mercies(stage, pacing, bot);
  mini(stage, pacing, bot);
  const cleared = outcome === "CLEAR" ? 1 : 0;
  if (bot !== "center-hold") {
    const row = `stage ${stage} ${bot} ${gun}`;
    const g = guns.get(row) ?? { flown: 0, clears: 0 };
    guns.set(row, { flown: g.flown + 1, clears: g.clears + cleared });
  }
  const key = `stage ${stage} ${bot}`;
  const t = tallies.get(key) ?? {
    flown: 0,
    clears: 0,
    secs: 0,
    kills: 0,
    lost: [0, 0, 0, 0],
  };
  const lost = [
    ...(pacing.match(/deaths\((.*?)\)/)?.[1] ?? "").matchAll(/:(\d+)/g),
  ];
  tallies.set(key, {
    flown: t.flown + 1,
    clears: t.clears + cleared,
    secs: t.secs + Number(secs),
    kills: t.kills + Number(line.match(/kills:\s*(\d+)/)?.[1]),
    lost: t.lost.map((n, i) => n + Number(lost[i]?.[1])),
  });
};

await Promise.all(
  Array.from({ length: Math.max(1, availableParallelism() - 2) }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const { stage, hull, path, tier, seed } = job;
      const side = path ? PATHS[path].side : "a";
      const out =
        await Bun.$`bun run scripts/playtest-stage.ts ${flags} --stage=${stage} --hull=${hull} --path=${side} --difficulty=${tier} --seed=${seed}`.text();
      for (const [, line, pacing] of out.matchAll(
        /^(\S.*)\n( {2}pacing:.*)$/gm,
      ))
        count(stage, path ?? hull, line, pacing);
    }
  }),
);

if (tallies.size === 0) throw new Error("no scorecard line was read");
for (const [key, t] of [...tallies].sort(([a], [b]) => a.localeCompare(b)))
  console.log(
    `${key.padEnd(20)} clears ${String(t.clears).padStart(2)}/${t.flown}  mean ${Math.round(t.secs / t.flown)}s  kills ${Math.round(t.kills / t.flown)}  lives lost ${t.lost.map((n) => (n / t.flown).toFixed(1)).join(" ")}`,
  );
STAGES.forEach((_, i) => {
  for (const bot of ["casual", "skilled"]) {
    const row = `stage ${i + 1} ${bot} `;
    const cells = [...guns]
      .filter(([key]) => key.startsWith(row))
      .map(([key, g]) => `${key.slice(row.length)} ${g.clears}/${g.flown}`)
      .sort();
    console.log(`${row}by gun  ${cells.join("  ")}`);
  }
});
paces.forEach(
  ({ gaps, phases, fights, minis, mercy, blind, shots, died }, i) => {
    if (shots === 0) return;
    const holes = [...gaps]
      .sort(([a], [b]) => a - b)
      .map(([at, secs]) => `${at}: ${secs.length}x ${mean(secs)}s`);
    console.log(`stage ${i + 1} boss  ${phases.map(mean).join("s  ")}s`);
    if (fights.length > 0)
      console.log(
        `stage ${i + 1} fight ${mean(fights)}s, shortest ${Math.min(...fights)}s`,
      );
    for (const bot of new Set(minis.map((m) => m.bot))) {
      const met = minis.filter((m) => m.bot === bot);
      const fell = met.filter((m) => m.fell);
      console.log(
        `stage ${i + 1} ${bot} mini-boss fell  ${fell.length}/${met.length}, in ${mean(fell.map((m) => m.secs))}s`,
      );
    }
    for (const bot of new Set(mercy.map((m) => m.bot))) {
      const flown = mercy.filter((m) => m.bot === bot);
      const all = flown.filter((m) => m.all).length;
      console.log(`stage ${i + 1} ${bot} spared all  ${all}/${flown.length}`);
    }
    for (const [bot, all] of Object.entries(died)) {
      const places = [...all]
        .sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }))
        .map(placeLine);
      console.log(
        `stage ${i + 1} ${bot} died  ${places.join(" | ") || "nowhere"}`,
      );
    }
    console.log(`stage ${i + 1} blind ${blind} of ${shots} shots`);
    console.log(`stage ${i + 1} empty ${holes.join(" | ") || "nowhere"}`);
  },
);
