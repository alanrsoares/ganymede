// Look at the game: fly to a moment without a window, then open it in the real
// renderer and take a picture.
//
//   bun run look 1:600 2:halt 2:fight 3:boss 4:boss@0.2 4:clear
//   bun run look maw-5/3:400 scout-1/1:600      # hull or path, and gun level
//   bun run look title --wait=3000,3000         # the title screen
//   bun run look elder/0.5 team-base            # exhibits of /gallery
//   bun run look 1:boss --size=390x844,844x390  # a phone, both ways
//   bun run look 1:600 --wait=1300,3000         # ms of play before a picture
//   bun run look run.json                       # the end of a recorded run
//   bun run look 1:600 --set=ganymede.hud.safe-colours:shown  # with a setting
//
// scripts/lib/moment.ts lists the moments. The pictures go to dist/look/, with
// all of them on dist/look/sheet.png. Needs a GPU, and
// `bunx playwright install chromium` or CHROME=<path to one>.

import { mkdir } from "node:fs/promises";
import { basename } from "node:path";
import { type Browser, chromium, type Page } from "playwright";
import { stageWindow } from "~/render/view";
import { type Picture, REAL_GPU, serve, sheet } from "./lib/browser";
import { endOf, flyTo, isMoment, packed } from "./lib/moment";

const OUT = "dist/look";
const TABS = 2; // more of them starve each other on one GPU

const args = process.argv.slice(2);
const flag = (name: string, fallback: string): string[] =>
  (
    args.find((a) => a.startsWith(`--${name}=`))?.split("=")[1] ?? fallback
  ).split(",");
const sizes = flag("size", "1280x800");
const waits = flag("wait", "1300").map(Number);
const settings = flag("set", "")
  .filter(Boolean)
  .map((s) => s.split(":"));
const names = args.filter((a) => !a.startsWith("--"));
if (names.length === 0) throw new Error("name a moment or an exhibit");

const open = async (browser: Browser, size: string): Promise<Page> => {
  const [width, height] = size.split("x").map(Number);
  const phone = Math.min(width, height) < 600;
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: phone ? 2 : 1,
    hasTouch: phone,
    isMobile: phone,
  });
  await context.addInitScript((kept) => {
    for (const [key, value] of kept) localStorage.setItem(key, value);
  }, settings);
  const page = await context.newPage();
  page.on("pageerror", (e) => console.error("[page]", e.message));
  page.on("console", (m) => {
    if (m.type() === "error") console.error("[page]", m.text().slice(0, 300));
  });
  return page;
};

/** Put the run in the page's storage, and take the title screen's Resume. */
const resume = async (page: Page, url: string, name: string) => {
  const { width, height } = page.viewportSize() ?? { width: 16, height: 9 };
  await page.addInitScript(
    ([key, text]) => localStorage.setItem(key, text),
    packed(
      isMoment(name)
        ? flyTo(name, stageWindow(width, height))
        : await endOf(name),
    ),
  );
  await page.goto(url);
  // The title screen moves until its intro ends, so do not wait for it to rest.
  const button = page.getByRole("button", { name: /^resume$/i }).first();
  await button.click({ force: true });
};

const exhibit = async (page: Page, url: string, name: string) => {
  await page.goto(`${url}/gallery#${name}`);
  await page.addStyleTag({
    content: "nav, section[aria-label=Controls] { display: none !important }",
  });
  await page.waitForSelector("canvas[data-drawn]");
};

const look = async (
  browser: Browser,
  url: string,
  name: string,
  at: string,
) => {
  const page = await open(browser, at);
  const inPlay = isMoment(name) || name.endsWith(".json");
  if (name === "title") await page.goto(url);
  else await (inPlay ? resume : exhibit)(page, url, name);
  const path = name.endsWith(".json") ? basename(name, ".json") : name;
  const label = path.replace(/[:/]/g, "-");
  const taken: Picture[] = [];
  for (const wait of waits) {
    await page.waitForTimeout(wait);
    const file = `${label}-${at}-${taken.length}`;
    const png = await page.screenshot({ path: `${OUT}/${file}.png` });
    taken.push({ name: file, png });
  }
  await page.context().close();
  return taken;
};

await mkdir(OUT, { recursive: true });
using server = await serve();
await using browser = await chromium.launch(REAL_GPU);
const jobs = sizes.flatMap((at) => names.map((name) => ({ name, at })));
const taken: Picture[][] = jobs.map(() => []);
const queue = [...jobs.entries()];
await Promise.all(
  Array.from({ length: TABS }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const [i, { name, at }] = job;
      taken[i] = await look(browser, server.url, name, at);
    }
  }),
);
await sheet(browser, taken.flat(), `${OUT}/sheet.png`);
console.log(`${taken.flat().length} pictures → ${OUT}/sheet.png`);
