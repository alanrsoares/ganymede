// Where the GPU time of a frame goes, by shader, at each graphics level.
//
//   bun run passes                             # all four stages, on a phone
//   bun run passes 3:look 4:boss               # the moments of `bun run look`
//   bun run passes 1:600 --level=low,medium --size=1920x1080 --dpr=1
//   bun run passes --vs=main --whole           # before and after, whole frames
//
// It holds one frame of play still and draws it over and over: whole, then
// without one shader of the scene after another. What a shader costs is what the
// frame saves without it. With `--vs` it draws that commit and this tree in
// turns, so heat and other programs touch them alike. The numbers are good for a
// share, and for a before and after. They do not say how fast a phone is. Needs
// belt-webdriver, as openPage in scripts/lib/browser.ts says.

import { join } from "node:path";
import { Glob } from "bun";
import { TIERS } from "~/render/quality";
import { stageWindow } from "~/render/view";
import { call, openPage, type Page, serve } from "./lib/browser";
import { type Held, holdFrames, median } from "./lib/hold";
import { flyTo, packed } from "./lib/moment";
import { treeOf } from "./lib/tree";

const MOMENTS = ["1:600", "1:boss", "2:halt", "2:boss", "3:look", "3:boss"];
const ROUNDS = 5;
const FRAMES = 200; // of a batch
const CLOCKS = 4096; // the most that one query set can hold
const RESUME_MS = 2500; // a kept run goes on slowly at first

const args = process.argv.slice(2);
const flag = (name: string, fallback: string): string =>
  args.find((a) => a.startsWith(`--${name}=`))?.split("=")[1] ?? fallback;
const [width, height] = flag("size", "390x844").split("x").map(Number);
const dpr = Number(flag("dpr", "3"));
const levels = flag("level", TIERS.join()).split(",");
const whole = args.includes("--whole");
const vs = flag("vs", "");
const named = args.filter((a) => !a.startsWith("--"));
const moments = named.length ? named : [...MOMENTS, "4:2600", "4:boss"];

interface Clocked extends Held {
  /** The shader to leave out. */
  without: string;
  /** Shaders that drew since the last batch began. */
  seen: Set<string>;
  /** The end of each pass. */
  clocks: GPUQuerySet;
  used: number;
  /** Frames wait here, so the GPU gets a batch at once and never idles. */
  waiting: GPUCommandBuffer[];
  submit: () => void;
}

/** Runs before the page, after `holdFrames`: clocks each pass and holds back
 * what the GPU gets. */
const clockPasses = (most: number) => {
  const { held } = window as unknown as { held: Clocked };
  held.waiting = [];
  const request = GPUAdapter.prototype.requestDevice;
  GPUAdapter.prototype.requestDevice = async function (asked) {
    const device = await request.call(this, {
      ...asked,
      requiredFeatures: ["timestamp-query"],
    });
    held.clocks = device.createQuerySet({ type: "timestamp", count: most });
    return device;
  };
  const { submit } = GPUQueue.prototype;
  GPUQueue.prototype.submit = function (buffers) {
    if (held.hold) held.waiting.push(...buffers);
    else submit.call(this, buffers);
  };
  held.submit = () => submit.call(held.device.queue, held.waiting.splice(0));
  const { beginRenderPass } = GPUCommandEncoder.prototype;
  GPUCommandEncoder.prototype.beginRenderPass = function (wanted) {
    if (!held.hold) return beginRenderPass.call(this, wanted);
    const timestampWrites = {
      querySet: held.clocks,
      endOfPassWriteIndex: held.used++,
    };
    return beginRenderPass.call(this, { ...wanted, timestampWrites });
  };
};

/** Runs before the page: knows each draw by the file of its shader. */
const nameDraws = (files: Record<string, string>) => {
  const { held } = window as unknown as { held: Clocked };
  held.seen = new Set();
  const names = new WeakMap<object, string>();
  const { createShaderModule, createRenderPipeline } = GPUDevice.prototype;
  GPUDevice.prototype.createShaderModule = function (wanted) {
    const module = createShaderModule.call(this, wanted);
    names.set(module, files[wanted.code] ?? "glow");
    return module;
  };
  GPUDevice.prototype.createRenderPipeline = function (wanted) {
    const pipeline = createRenderPipeline.call(this, wanted);
    names.set(pipeline, names.get(wanted.vertex.module) ?? "");
    return pipeline;
  };
  const { setPipeline, draw, drawIndexed } = GPURenderPassEncoder.prototype;
  GPURenderPassEncoder.prototype.setPipeline = function (pipeline) {
    names.set(this, names.get(pipeline) ?? "");
    setPipeline.call(this, pipeline);
  };
  const wanted = (pass: object): boolean => {
    const name = names.get(pass) ?? "";
    held.seen.add(name);
    return name !== held.without;
  };
  GPURenderPassEncoder.prototype.draw = function (...all) {
    if (wanted(this)) draw.apply(this, all);
  };
  GPURenderPassEncoder.prototype.drawIndexed = function (...all) {
    if (wanted(this)) drawIndexed.apply(this, all);
  };
};

/** Milliseconds of the GPU for one frame, `without` one shader. */
const batch = (page: Page, without = ""): Promise<number> =>
  page.evaluate(
    async ({ without, frames }) => {
      const { held } = window as unknown as { held: Clocked };
      const { device } = held;
      held.without = without;
      held.seen.clear();
      held.used = 0;
      for (let i = 0; i < frames; i++)
        for (const f of held.queue.splice(0)) f(held.clock);
      const size = held.used * 8;
      const solved = device.createBuffer({
        size,
        usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
      });
      const read = device.createBuffer({
        size,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
      const encoder = device.createCommandEncoder();
      encoder.resolveQuerySet(held.clocks, 0, held.used, solved, 0);
      encoder.copyBufferToBuffer(solved, 0, read, 0, size);
      held.waiting.push(encoder.finish());
      held.submit();
      await read.mapAsync(GPUMapMode.READ);
      const at = new BigUint64Array(read.getMappedRange());
      const span = Number(at[at.length - 1] - at[held.used / frames - 1]);
      solved.destroy();
      read.destroy();
      if (held.errors) throw new Error(`${held.errors} WebGPU errors`);
      return span / 1e6 / (frames - 1);
    },
    { without, frames: FRAMES },
  );

const store = (kept: (readonly string[])[]) => {
  for (const [key, value] of kept) localStorage.setItem(key, value);
};

/** Each shader of a tree by its text, to know a module by its code. */
const shadersOf = async (tree: string): Promise<Record<string, string>> => {
  const files: Record<string, string> = {};
  const glob = new Glob("src/shaders/*.wgsl");
  for await (const path of glob.scan({ cwd: tree })) {
    const code = await Bun.file(join(tree, path)).text();
    files[code] = path.split("/").at(-1)?.slice(0, -5) ?? "";
  }
  return files;
};

interface Build {
  readonly name: string;
  readonly url: string;
  readonly shaders: Record<string, string>;
}

const open = async (build: Build, moment: string, level: string) => {
  const run = packed(flyTo(moment, stageWindow(width, height)));
  const before = [
    call(holdFrames),
    call(clockPasses, CLOCKS),
    call(nameDraws, build.shaders),
    call(store, [["ganymede.gfx.mode", level], run]),
  ];
  const touch = Math.min(width, height) < 600;
  const page = await openPage({ width, height, dpr, touch }, before.join(";"));
  await page.step("goto", build.url);
  await page.step("wait-for", "canvas[data-drawn]");
  await page.step("click", "role=button:Resume");
  await Bun.sleep(RESUME_MS);
  await page.evaluate(() => {
    const { held } = window as unknown as { held: Clocked };
    held.hold = true;
    held.clock = performance.now();
  });
  await Bun.sleep(100);
  await batch(page); // only warms up
  return page;
};

/** The shaders that drew in the last batch, and "" for the whole frame. */
const partsOf = async (page: Page): Promise<string[]> => {
  if (whole) return [""];
  const seen = await page.evaluate(() => [
    ...(window as unknown as { held: Clocked }).held.seen,
  ]);
  return ["", ...seen.filter((name) => name !== "glow")];
};

/** The median time of each page without each shader, all drawn in turns. */
const inTurns = async (pages: Page[], names: string[]) => {
  const took = pages.map(() => names.map(() => [] as number[]));
  for (let i = 0; i < ROUNDS; i++)
    for (const [n, name] of names.entries())
      for (const [p, page] of pages.entries())
        took[p][n].push(await batch(page, name));
  return took.map((of) => of.map(median));
};

const told = (names: string[], [frame, ...rest]: number[]): string => {
  const words = rest
    .map((left, i) => ({ name: names[i + 1], cost: Math.max(0, frame - left) }))
    .toSorted((a, b) => b.cost - a.cost)
    .map(({ name, cost }) => {
      const share = Math.round((100 * cost) / frame);
      return `${name} ${cost.toFixed(3)} (${share}%)`;
    });
  const sum = `${frame.toFixed(3)} ms`;
  return words.length ? `${sum} = ${words.join(", ")}` : sum;
};

const measure = async (builds: Build[], moment: string, level: string) => {
  const pages: Page[] = [];
  try {
    for (const build of builds) pages.push(await open(build, moment, level));
    // The newest is last: its shaders are the ones that there are now.
    const names = await partsOf(pages[pages.length - 1]);
    for (const [i, times] of (await inTurns(pages, names)).entries())
      console.log(
        `${moment} ${level} ${builds[i].name}: ${told(names, times)}`,
      );
  } finally {
    for (const page of pages) await page[Symbol.asyncDispose]();
  }
};

const trees = [...(vs ? [await treeOf(vs)] : []), process.cwd()];
const servers: Awaited<ReturnType<typeof serve>>[] = [];
try {
  const builds: Build[] = [];
  for (const [i, tree] of trees.entries()) {
    const server = await serve("/", tree);
    servers.push(server);
    const name = i < trees.length - 1 ? vs : "now";
    builds.push({ name, url: server.url, shaders: await shadersOf(tree) });
  }
  for (const moment of moments)
    for (const level of levels) await measure(builds, moment, level);
} finally {
  for (const server of servers) server[Symbol.dispose]();
}
