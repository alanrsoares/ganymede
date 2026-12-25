// Measure the game's sound without a speaker: each sound goes through the real
// audio graph into a buffer, and this says how loud it is and where it sits.
//
//   bun run scripts/loudness.ts                  # every sound
//   bun run scripts/loudness.ts gun impact kill  # some of them
//   bun run scripts/loudness.ts stage --only=all # 30 s of play, music and all
//   bun run scripts/loudness.ts stage --only=music
//   bun run scripts/loudness.ts kill --keep=dir  # and keep the wav files
//
// Needs `bunx playwright install chromium` or CHROME=<path to one>.
import { mkdir } from "node:fs/promises";
import { chromium, type Page } from "playwright";
import type { Job, render } from "./lib/loudness-page";
import { read } from "./lib/meter";
import { toWav } from "./lib/wav";

declare global {
  interface Window {
    render: typeof render;
    names: string[];
  }
}

const args = process.argv.slice(2);
const flag = (name: string) =>
  args.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
const asked = args.filter((a) => !a.startsWith("--"));
const only = flag("only") ?? "sfx";
const keep = flag("keep");
const TABS = 4;

const built = await Bun.build({
  entrypoints: [`${import.meta.dir}/lib/loudness-page.ts`],
  target: "browser",
});
if (!built.success) throw new AggregateError(built.logs);
const script = await built.outputs[0].text();

const taken = new Map<string, Float32Array>();
const page = (body: string, type: string) =>
  new Response(body, { headers: { "content-type": type } });
const server = Bun.serve({
  port: 0,
  async fetch(req) {
    const { pathname } = new URL(req.url);
    if (pathname === "/") return page("<!doctype html>", "text/html");
    if (pathname === "/page.js") return page(script, "text/javascript");
    if (pathname.startsWith("/assets/"))
      return new Response(Bun.file(`${import.meta.dir}/../src${pathname}`));
    taken.set(pathname.slice(1), new Float32Array(await req.arrayBuffer()));
    return new Response();
  },
});

const browser = await chromium.launch({ executablePath: process.env.CHROME });
const open = async (): Promise<Page> => {
  const tab = await (await browser.newContext()).newPage();
  tab.on("pageerror", (e) => console.error("[page]", e.message));
  await tab.goto(server.url.href);
  await tab.addScriptTag({ url: "/page.js", type: "module" });
  await tab.waitForFunction(() => window.names);
  return tab;
};

const n = (v: number, width = 7) => v.toFixed(1).padStart(width);
const levels: Job["levels"] =
  only === "all"
    ? {}
    : Object.fromEntries(
        ["music", "sfx", "voice"].filter((b) => b !== only).map((b) => [b, 0]),
      );

const measure = async (name: string): Promise<string> => {
  const tab = await open();
  await tab.evaluate((job) => window.render(job), {
    name,
    levels,
    to: `/${name}`,
  });
  await tab.context().close();
  const pcm = taken.get(name) ?? new Float32Array(2);
  taken.delete(name);
  const half = pcm.length / 2;
  const [left, right] = [pcm.subarray(0, half), pcm.subarray(half)];
  if (keep) await Bun.write(`${keep}/${name}.wav`, toWav([left, right]));
  const r = read(left, right);
  return `${name.padEnd(20)}${n(r.full)}${n(r.mean)}${n(r.small)}${n(r.peak)}${r.length.toFixed(2).padStart(7)}  |${r.bands.map((b) => n(b)).join("")}  |${n(r.side)}`;
};

try {
  if (keep) await mkdir(keep, { recursive: true });
  const first = await open();
  const names = asked.length ? asked : await first.evaluate(() => window.names);
  await first.context().close();
  console.log(
    `${"".padEnd(20)}   LUFS   mean >300Hz   peak length |   <120   -300    -1k    -4k    >4k  |  right`,
  );
  const lines: string[] = [];
  const queue = [...names.entries()];
  await Promise.all(
    Array.from({ length: TABS }, async () => {
      for (let job = queue.shift(); job; job = queue.shift())
        lines[job[0]] = await measure(job[1]);
    }),
  );
  console.log(lines.join("\n"));
} finally {
  await browser.close();
  server.stop(true);
}
