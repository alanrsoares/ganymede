// Fly a recorded run again, from the file that the pause menu saves.
//
//   bun run replay ganymede-run.json
//
// A run is exact only in the engine that recorded it. Bun has Safari's, so it
// flies here first. If the end is another one, it flies in Chromium, which has
// the engine of Chrome and Edge (`bunx playwright install chromium`, or
// CHROME=<path to one>). `bun run look <file>` photographs the end.

import { $ } from "bun";
import { chromium } from "playwright";
import { type Played, playBack, type Recording } from "~/runtime/replay";
import { unpackRun } from "~/runtime/savedRun";

const [path] = process.argv.slice(2);
if (!path) throw new Error("name the file of a recorded run");
const text = await Bun.file(path).text();
const { agent, start }: Recording = JSON.parse(text);

const simAt = async (commit: string) =>
  (await $`git rev-parse ${commit}:src/world`.nothrow().quiet().text()).trim();

/** Another sim makes another run of the same messages: name the right one. */
const checkSim = async () => {
  const sim = unpackRun(start)?.sim ?? "";
  if (sim === "dev" || sim === (await simAt("HEAD"))) return;
  const commits = (await $`git log --format=%h -- src/world`.text()).trim();
  for (const commit of commits.split("\n"))
    if ((await simAt(commit)) === sim)
      throw new Error(`recorded on another sim: git checkout ${commit}`);
  throw new Error(`recorded on a sim that is not in this history: ${sim}`);
};

const inChromium = async (): Promise<Played> => {
  const built = await Bun.build({
    entrypoints: ["src/runtime/replay.ts"],
    target: "browser",
  });
  const code = await built.outputs[0].text();
  const browser = await chromium.launch({
    executablePath: process.env.CHROME,
  });
  try {
    const page = await browser.newPage();
    // A blank page has no localStorage, and the game asks for it.
    const home = "http://replay.localhost/";
    await page.route(home, (route) =>
      route.fulfill({ contentType: "text/html", body: "" }),
    );
    await page.goto(home);
    return await page.evaluate(
      async ([code, text]) => {
        const type = "text/javascript";
        const url = URL.createObjectURL(new Blob([code], { type }));
        return (await import(url)).playBack(text);
      },
      [code, text],
    );
  } finally {
    await browser.close();
  }
};

const describe = ({ world, ticks }: Played): string => {
  const { run, config, score } = world;
  return [
    config.run?.stage?.name ?? `Arena, wave ${run?.waves?.wave}`,
    `${ticks} ticks`,
    `${score[config.run?.playerTeam ?? ""] ?? 0} points`,
    `${run?.kills} kills`,
    `${run?.lives} lives`,
    world.boss && `boss ${world.boss.name}, phase ${world.boss.phase + 1}`,
    run?.over && "over",
  ]
    .filter(Boolean)
    .join(" · ");
};

await checkSim();
console.log(`recorded on ${agent}`);
for (const [engine, fly] of [
  ["Bun", async () => playBack(text)],
  ["Chromium", inChromium],
] as const) {
  const played = await fly();
  console.log(`${engine}: ${describe(played)}`);
  if (played.same) {
    console.log("It ends in the same world as the recording.");
    process.exit(0);
  }
}
console.error("Neither engine ends in the world of the recording.");
process.exit(1);
