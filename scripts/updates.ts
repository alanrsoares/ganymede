// Ship three versions of the built game to one player, and check what the
// player gets: what is downloaded, which version plays, and that a saved run
// is safe. Run `bun run build` first.
//
//   bun run updates

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, normalize } from "node:path";
import { $ } from "bun";
import { chromium, type Page } from "playwright";
import { stageWindow } from "~/render/view";
import { NO_OPENING } from "./lib/browser";
import { flyTo, packed } from "./lib/moment";
import { buildWorker } from "./pwa";

const SIM = (await $`git rev-parse HEAD:src/world`.text()).trim();
const work = await mkdtemp(join(tmpdir(), "updates-"));

/** The build again, with code that tells its number. */
const version = async (n: number, sim: string): Promise<string> => {
  const dir = join(work, `v${n}`);
  await $`cp -R dist ${dir}`;
  const [code] = [...new Bun.Glob("chunk-*.js").scanSync(dir)];
  const mark = `\n;document.documentElement.dataset.version="${n}";`;
  const text = await Bun.file(join(dir, code)).text();
  await Bun.write(join(dir, code), text.replaceAll(SIM, sim) + mark);
  await buildWorker(dir, sim);
  return dir;
};
const [first, second, third] = [
  await version(1, SIM),
  await version(2, SIM),
  await version(3, "another sim"),
];

let live = first;
let up = true;
let sent: string[] = [];
using server = Bun.serve({
  port: 0,
  fetch: async (req) => {
    const path = normalize(new URL(req.url).pathname);
    const file = Bun.file(join(live, path === "/" ? "index.html" : path));
    if (!up || !(await file.exists()))
      return new Response(null, { status: 404 });
    if (path !== "/sw.js") sent.push(path);
    return new Response(file, { headers: { "cache-control": "max-age=600" } });
  },
});

let failed = false;
const check = (what: string, seen: unknown, wanted: unknown) => {
  const ok = Bun.deepEquals(seen, wanted);
  failed ||= !ok;
  console.log(ok ? "ok  " : "FAIL", what, ok ? "" : `→ ${Bun.inspect(seen)}`);
};

const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  args: ["--enable-unsafe-webgpu", "--use-angle=metal"],
});
const context = await browser.newContext();
await context.addInitScript(NO_OPENING);
const playing = async (page: Page) => {
  await page.waitForSelector('[data-pad-root="title"]');
  return page.evaluate(() => document.documentElement.dataset.version);
};
const open = async (): Promise<Page> => {
  const page = await context.newPage();
  page.on("pageerror", (e) => console.error("[page]", e.message));
  await page.goto(server.url.href);
  return page;
};
/** Close the game, so that no page holds the version in play. */
const reopen = async (page: Page): Promise<Page> => {
  await page.close();
  await Bun.sleep(500);
  return open();
};
const offered = (page: Page, text: string) =>
  page
    .getByRole("button", { name: text })
    .waitFor({ timeout: 15_000 })
    .then(
      () => true,
      () => false,
    );
const hasRun = (page: Page) =>
  page.getByRole("button", { name: "Resume" }).isVisible();

try {
  let page = await open();
  check("the first visit plays version 1", await playing(page), "1");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });

  live = second;
  sent = [];
  page = await reopen(page);
  check("version 1 still plays", await playing(page), "1");
  check("2 is offered", await offered(page, "New version · reload"), true);
  const got = sent.filter((f) => !f.includes("/music/"));
  check(
    "only the code came",
    got.map((f) => f.slice(0, 7)),
    ["/chunk-"],
  );

  const [key, run] = packed(flyTo("1:boss", stageWindow(1280, 720)));
  const kept = JSON.stringify({ ...JSON.parse(run), sim: SIM });
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [key, kept]);
  page = await reopen(page);
  check("the next launch takes 2 by itself", await playing(page), "2");
  check("the saved run is there", await hasRun(page), true);

  live = third;
  page = await reopen(page);
  const ends = "New version · ends your saved run";
  check("3 warns of the run", await offered(page, ends), true);
  page = await reopen(page);
  check("closed and opened, 2 still plays", await playing(page), "2");
  check("the saved run is still there", await hasRun(page), true);
  await page.getByRole("button", { name: ends }).click();
  await page.waitForFunction(
    () => document.documentElement.dataset.version === "3",
  );
  check("a press takes 3", await playing(page), "3");
  check("and ends the run", await hasRun(page), false);

  up = false;
  page = await reopen(page);
  check("it opens with no network", await playing(page), "3");
} finally {
  await browser.close();
  await rm(work, { recursive: true });
}
process.exit(failed ? 1 : 0);
