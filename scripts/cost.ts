// What a frame costs now against an older commit, on this machine's GPU.
//
//   bun run cost main~3              # the biggest bodies, desktop and phone
//   bun run cost main~3 elder/1 mite # only these gallery exhibits
//
// It draws both versions in turns, so heat and other programs touch them alike.
// A frame is the CPU and the GPU together. Needs CHROME=<path to a browser>.

import { mkdtemp, symlink, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { $ } from "bun";
import { type Browser, chromium, type Page } from "playwright";
import { REAL_GPU, serve } from "./lib/browser";

const BATCHES = 9;
const SCREENS = [
  { name: "desktop", viewport: { width: 1920, height: 1080 }, dpr: 1 },
  { name: "phone", viewport: { width: 390, height: 844 }, dpr: 3 },
] as const;

interface Held {
  device: GPUDevice;
  errors: number;
  hold: boolean;
  queue: FrameRequestCallback[];
  clock: number;
}

/** Runs before the page: keeps its device, and its frames once `hold` is set. */
const holdFrames = () => {
  const held = {
    errors: 0,
    hold: false,
    queue: [],
    clock: 0,
  } as unknown as Held;
  Object.assign(window, { held });
  const request = GPUAdapter.prototype.requestDevice;
  GPUAdapter.prototype.requestDevice = async function (...args) {
    held.device = await request.apply(this, args);
    held.device.addEventListener("uncapturederror", () => held.errors++);
    return held.device;
  };
  const raf = window.requestAnimationFrame.bind(window);
  const keep = (f: FrameRequestCallback) => held.queue.push(f);
  window.requestAnimationFrame = (f) =>
    held.hold ? keep(f) : raf((t) => void (held.hold ? keep(f) : f(t)));
};

const open = async (
  browser: Browser,
  url: string,
  screen: (typeof SCREENS)[number],
): Promise<Page> => {
  const context = await browser.newContext({
    viewport: screen.viewport,
    deviceScaleFactor: screen.dpr,
  });
  const page = await context.newPage();
  await page.addInitScript(holdFrames);
  await page.goto(url);
  await page.waitForSelector("canvas[data-drawn]", { timeout: 20_000 });
  await page.evaluate(() => {
    const { held } = window as unknown as { held: Held };
    held.hold = true;
    held.clock = performance.now();
  });
  await page.waitForTimeout(100);
  return page;
};

/** Milliseconds for one frame, over a batch as fast as the machine can go. */
const batch = (page: Page): Promise<number> =>
  page.evaluate(async () => {
    const { held } = window as unknown as { held: Held };
    const frames = 60;
    await held.device.queue.onSubmittedWorkDone();
    const from = performance.now();
    for (let i = 0; i < frames; i++) {
      held.clock += 1000 / 60;
      if (held.queue.length === 0) throw new Error("the page stopped drawing");
      for (const f of held.queue.splice(0)) f(held.clock);
    }
    await held.device.queue.onSubmittedWorkDone();
    if (held.errors) throw new Error(`${held.errors} WebGPU errors`);
    return (performance.now() - from) / frames;
  });

const median = (all: readonly number[]): number =>
  all.toSorted((a, b) => a - b)[Math.floor(all.length / 2)];

const inTurns = async (old: Page, now: Page): Promise<[number, number]> => {
  const times: [number[], number[]] = [[], []];
  await batch(old); // the first batch only warms up
  await batch(now);
  for (let k = 0; k < BATCHES; k++) {
    if (k % 2) times[1].push(await batch(now));
    times[0].push(await batch(old));
    if (k % 2 === 0) times[1].push(await batch(now));
  }
  return [median(times[0]), median(times[1])];
};

const [ref, ...wanted] = process.argv.slice(2);
if (!ref) throw new Error("name a commit: bun run cost main~3");
const exhibits = wanted.length ? wanted : ["elder/1", "chaos/1", "mite"];

const tree = join(await mkdtemp(join(tmpdir(), "cost-")), "old");
await $`git worktree add -q --detach ${tree} ${ref}`;
const modules = join(tree, "node_modules");
await symlink(join(process.cwd(), "node_modules"), modules);
const servers = await Promise.all([
  serve("/gallery", { cwd: tree, port: 3871 }),
  serve("/gallery", { port: 3872 }),
]);
const browser = await chromium.launch(REAL_GPU);
try {
  for (const screen of SCREENS)
    for (const exhibit of exhibits) {
      const [old, now] = await Promise.all(
        servers.map((s) =>
          open(browser, `${s.url}/gallery#${exhibit}`, screen),
        ),
      );
      const [a, b] = await inTurns(old, now);
      const change = `${b < a ? "" : "+"}${(b - a).toFixed(2)}`;
      console.log(
        `${screen.name} ${exhibit}: ${a.toFixed(2)} → ${b.toFixed(2)} ms (${change})`,
      );
      await Promise.all([old, now].map((p) => p.context().close()));
    }
} finally {
  await browser.close();
  for (const s of servers) s.stop();
  await unlink(modules); // the link only, or git finds the tree unclean
  await $`git worktree remove ${tree}`;
}
