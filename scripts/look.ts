// Look at the game: fly to a moment without a window, then open it in the real
// renderer and take a picture.
//
//   bun run look 1:600 2:halt 2:fight 3:boss 4:boss@0.2 4:clear
//   bun run look 2:1260c 2:1640c                # cells of the stage flown
//   bun run look maw-5/3:400 scout-1/1:600      # hull or path, and gun level
//   bun run look 4:landed+260 4:boss@0.8+40     # ticks after a moment
//   bun run look 3:boss@0.12! --wait=4000       # the last fall, and its results
//   bun run look title --wait=3000,3000         # the title screen
//   bun run look title! maw-4/title!            # the title after a loss
//   bun run look title --set=ganymede.opening:on --wait=0,1000,1000  # what comes before it
//   bun run look title --press=Codex            # a screen, by its buttons
//   bun run look title --set=ganymede.chapter-zero.v1:due --press=Arcade,"Start run" --wait=6000  # chapter 0
//   bun run look title --press=Story,Start,2000,Skip  # a number waits, in ms
//   bun run look title --press=Arcade,text=Arena,"Start run"  # what is no button
//   bun run look elder/0.5 team-base            # exhibits of /gallery
//   bun run look hound --panels                 # with the gallery's own panels
//   bun run look hound --panels --keys=Meta+k   # and after these keys
//   bun run look lore/control/stage/3           # the map of the lore
//   bun run look passage-2/0.45                 # the way down from stage 2, part way
//   bun run look 1:boss --size=390x844,844x390  # a phone, both ways
//   bun run look 1:600 --wait=1300,3000         # ms of play before a picture
//   bun run look run.json                       # the end of a recorded run
//   bun run look 4:boss title --vs=main         # each beside another commit
//   bun run look 1:600 --set=ganymede.hud.safe-colours:shown  # with a setting
//   bun run look 4:landed+990 --marks=bones,obeyed  # with marks of the pilot
//   bun run look 1:420c --marks=wreck           # a run that comes after a lost one
//   bun run look scout-4/4:-600c --marks=story     # a chapter of the story mode
//
// scripts/lib/moment.ts lists the moments. The pictures go to dist/look/, with
// all of them on dist/look/sheet.png, or on sheet-1.png and so on. Needs a GPU and belt-webdriver, as
// openPage in scripts/lib/browser.ts says. It opens no window.

import { mkdir } from "node:fs/promises";
import { basename } from "node:path";
import { EXHIBITS } from "~/gallery/exhibits";
import { FLIGHTS } from "~/gallery/flights";
import { isLore } from "~/gallery/lore";
import { stageWindow } from "~/render/view";
import type { StageWindow } from "~/world";
import { BELT, call, openPage, type Page, serve } from "./lib/browser";
import {
  dreamt,
  endOf,
  flyTo,
  having,
  isDream,
  isMoment,
  packed,
} from "./lib/moment";
import { treeOf } from "./lib/tree";

const OUT = "dist/look";
const PAGES = 2; // more of them starve each other on one GPU

const args = process.argv.slice(2);
const flag = (name: string, fallback: string): string[] =>
  (
    args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ??
    fallback
  ).split(",");
const sizes = flag("size", "1280x800");
const waits = flag("wait", "1300").map(Number);
// A value can be JSON, with commas and colons of its own.
const settings = flag("set", "")
  .join()
  .split(/,(?=[\w.-]+:)/)
  .filter(Boolean)
  .map((s) => [s.slice(0, s.indexOf(":")), s.slice(s.indexOf(":") + 1)]);
const presses = flag("press", "").filter(Boolean);
/** A button by its name, or any selector of belt-webdriver. */
const targetOf = (press: string): string =>
  press.includes("=") ? press : `role=button:${press}`;
const keys = flag("keys", "").filter(Boolean);
const panels = args.includes("--panels");
const marks = flag("marks", "").filter(Boolean);
having(marks); // a wrong name stops the tool here
const names = args.filter((a) => !a.startsWith("--"));
if (names.length === 0) throw new Error("name a moment or an exhibit");
const isMap = (name: string): boolean => isLore(`#${name}`);
const known = (name: string): boolean =>
  name === "title" ||
  isMap(name) ||
  isDream(name) ||
  name.endsWith(".json") ||
  isMoment(name) ||
  [...EXHIBITS, ...FLIGHTS].some(({ id }) => id === name.split("/")[0]);
// The gallery opens its first exhibit for a name that it does not have.
const lost = names.filter((name) => !known(name));
if (lost.length) throw new Error(`no such moment or exhibit: ${lost}`);

/** Put `kept` in the page's storage before its own scripts read it. */
const store = (kept: (readonly string[])[]) => {
  for (const [key, value] of kept) localStorage.setItem(key, value);
};

/** The title has gone, and so has the loader that builds the stage after it. */
const untilFlown = () =>
  new Promise<void>((done) => {
    let clear = 0;
    const look = () => {
      const covered =
        document.querySelector('[data-pad-root="title"]') ||
        document.querySelector("#loader:not(.loaded)");
      // The loader comes a frame after the title goes.
      clear = covered ? 0 : clear + 1;
      if (clear > 5) done();
      else requestAnimationFrame(look);
    };
    look();
  });

const show = async (page: Page, url: string, name: string, inPlay: boolean) => {
  const inGame = name === "title" || isDream(name) || inPlay;
  await page.step("goto", inGame ? url : `${url}/gallery#${name}`);
  await page.step(
    "wait-for",
    isMap(name) ? "[data-lore]" : "canvas[data-drawn]",
  );
  if (isMap(name)) return;
  // The title screen takes the run from the storage.
  if (inPlay) {
    await page.step("click", "role=button:Resume");
    await page.evaluate(untilFlown);
  }
  if (inGame || panels) return;
  await page.evaluate(() => {
    const style = document.createElement("style");
    style.textContent =
      "nav, section[aria-label=Controls] { display: none !important }";
    document.head.append(style);
  });
};

interface Job {
  readonly url: string;
  readonly name: string;
  readonly at: string;
  readonly tag: string;
}

/** What the page finds in its storage, for the title to read. */
const keptFor = async (name: string, window: StageWindow) => {
  if (isDream(name)) return [dreamt(name, window)];
  if (isMoment(name)) {
    const run = flyTo(name, window);
    return [packed({ ...run, memory: having(marks, run.world) })];
  }
  return name.endsWith(".json") ? [packed(await endOf(name))] : [];
};

const look = async ({ url, name, at, tag }: Job) => {
  const [width, height] = at.split("x").map(Number);
  const phone = Math.min(width, height) < 600;
  const inPlay = isMoment(name) || name.endsWith(".json");
  const kept = await keptFor(name, stageWindow(width, height));
  await using page = await openPage(
    { width, height, dpr: phone ? 2 : 1, touch: phone },
    call(store, [...settings, ...kept]),
  );
  await show(page, url, name, inPlay);
  for (const press of presses)
    if (/^\d+$/.test(press)) await Bun.sleep(Number(press));
    else await page.step("click", targetOf(press));
  for (const key of keys) await page.step("press", key);
  const path = name.endsWith(".json") ? basename(name, ".json") : name;
  const label = path.replace(/[:/+]/g, "-").replace("!", "-lost");
  const taken: string[] = [];
  for (const wait of waits) {
    await Bun.sleep(wait);
    const file = `${OUT}/${label}-${at}-${taken.length}${tag}.png`;
    await page.screenshot(file);
    taken.push(file);
  }
  return taken;
};

await mkdir(OUT, { recursive: true });
using server = await serve();
const [ref] = flag("vs", "").filter(Boolean);
using old = ref ? await serve("/", await treeOf(ref)) : null;
const jobs: Job[] = sizes.flatMap((at) =>
  names.flatMap((name) => [
    ...(old ? [{ url: old.url, name, at, tag: "-before" }] : []),
    { url: server.url, name, at, tag: "" },
  ]),
);
const taken: string[][] = jobs.map(() => []);
const queue = [...jobs.entries()];
await Promise.all(
  Array.from({ length: PAGES }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      taken[job[0]] = await look(job[1]);
    }
  }),
);
const pictures = taken.flat();
const across = old ? 2 : 3; // a longer row is too small to read
const sheets = Math.ceil(pictures.length / across);
for (let i = 0; i < sheets; i++) {
  const file = `${OUT}/sheet${sheets > 1 ? `-${i + 1}` : ""}.png`;
  const row = pictures.slice(i * across, (i + 1) * across);
  await Bun.$`${BELT} sheet ${file} ${row}`.quiet();
  console.log(`${row.length} pictures → ${file}`);
}
