// Visual tests: draw every gallery exhibit in the real renderer and compare it
// with the picture kept in test/shots/.
//
//   bun run shots                  # compare all; exit 1 on a difference
//   bun run shots elder fight-3    # only these
//   bun run shots --update         # accept what is drawn now
//
// It starts its own server, so it never sees a stale bundle, and draws on
// Chromium's software GPU, so every machine makes the same picture. What
// differs is written to dist/shots/ as before | now | difference.
// Needs `bunx playwright install chromium`, or CHROME=<path to one>.

import { mkdir } from "node:fs/promises";
import { type Browser, chromium, type Page } from "playwright";
import { EXHIBITS } from "~/gallery/exhibits";

const KEPT = "test/shots";
const OUT = "dist/shots";
const SIDE = 192; // px
const WIDE = Math.round((SIDE * 16) / 9); // the whole field of a boss fight
const AT = 700; // ms on the exhibit's clock
const BLAST_AT = 50; // a muzzle flash is gone soon after
const TABS = 4;
// A pixel differs when a channel moves this far; a shot when enough pixels do.
const CHANNEL = 24;
const SHARE = 0.004;
// Noise that rounds differently on x86 and Arm needs more room.
const ROUGH: Record<string, number> = {
  "blast-ichor-0": 0.03,
  "portal-0": 0.06,
  "pulsar-0": 0.01,
};

const SOFTWARE = [
  "--enable-unsafe-webgpu",
  "--use-webgpu-adapter=swiftshader",
  "--enable-unsafe-swiftshader",
];
// Without these a Linux machine with no GPU cannot show a WebGPU canvas: the
// device is destroyed at the first frame, or the canvas stays blank.
const LINUX = [
  "--enable-features=Vulkan",
  "--use-vulkan=swiftshader",
  "--use-angle=swiftshader",
  "--ignore-gpu-blocklist",
];

const args = process.argv.slice(2);
const update = args.includes("--update");
const wanted = args.filter((a) => !a.startsWith("--"));

interface Shot {
  readonly name: string;
  readonly hash: string;
  readonly width: number;
}

/** Every body where the dial picks one, the lowest and highest rank, or a
 * worn state: at the far end a base is gone and a clock is back at its start. */
const dialsOf = (steps = 1): number[] =>
  steps === 1 ? [0] : steps === 3 ? [0, 0.5, 1] : [0, steps > 5 ? 0.6 : 1];

const shots: Shot[] = EXHIBITS.filter(
  (e) => wanted.length === 0 || wanted.includes(e.id),
).flatMap((e) =>
  dialsOf(e.dial?.steps).map((dial, i) => ({
    name: `${e.id}-${i}`,
    hash: `${e.id}/${dial}/${e.id.startsWith("blast-") ? BLAST_AT : AT}`,
    width: e.id.startsWith("fight-") ? WIDE : SIDE,
  })),
);

const serve = async () => {
  const port = 3900 + Math.floor(Math.random() * 90);
  const proc = Bun.spawn(["bun", "run", "src/server.ts"], {
    env: { ...process.env, PORT: String(port), NODE_ENV: "development" },
    stdout: "ignore",
    stderr: "ignore",
  });
  const url = `http://localhost:${port}/gallery`;
  for (let i = 0; i < 80; i++) {
    if (
      await fetch(url).then(
        (r) => r.ok,
        () => false,
      )
    )
      break;
    await Bun.sleep(250);
  }
  return { url, stop: () => proc.kill() };
};

const openTab = async (browser: Browser, url: string): Promise<Page> => {
  const page = await browser.newPage({
    viewport: { width: SIDE, height: SIDE },
  });
  page.on("pageerror", (e) => console.error("[page]", e.message));
  await page.goto(`${url}#${shots[0].hash}`);
  await page.addStyleTag({
    content: "nav, section[aria-label=Controls] { display: none !important }",
  });
  return page;
};

const frames = (page: Page, n: number) =>
  page.evaluate(async (count) => {
    for (let i = 0; i < count; i++)
      await new Promise((done) => requestAnimationFrame(done));
  }, n);

const draw = async (page: Page, { hash, width }: Shot): Promise<Buffer> => {
  if (page.viewportSize()?.width !== width)
    await page.setViewportSize({ width, height: SIDE });
  await page.evaluate((h) => {
    location.hash = h;
  }, hash);
  await frames(page, 3);
  return page.screenshot();
};

/** Compare two PNGs in the page, which can already decode them. */
const compare = (page: Page, before: string, now: string) =>
  page.evaluate(
    async ({ before, now, limit }) => {
      const load = async (b64: string) => {
        const img = new Image();
        img.src = `data:image/png;base64,${b64}`;
        await img.decode();
        return img;
      };
      const [a, b] = [await load(before), await load(now)];
      const canvas = document.createElement("canvas");
      canvas.width = b.width * 3;
      canvas.height = b.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("no 2d canvas");
      ctx.drawImage(a, 0, 0);
      ctx.drawImage(b, b.width, 0);
      const pa = ctx.getImageData(0, 0, b.width, b.height);
      const pb = ctx.getImageData(b.width, 0, b.width, b.height).data;
      let off = 0;
      for (let i = 0; i < pb.length; i += 4) {
        const gap = Math.max(
          ...[0, 1, 2].map((k) => Math.abs(pa.data[i + k] - pb[i + k])),
        );
        if (gap > limit) off++;
        pa.data.fill(gap > limit ? 255 : gap, i, i + 3);
      }
      ctx.putImageData(pa, b.width * 2, 0);
      return {
        share: off / (b.width * b.height),
        sheet: canvas.toDataURL("image/png").split(",")[1],
      };
    },
    { before, now, limit: CHANNEL },
  );

const judge = async (page: Page, shot: Shot): Promise<string | null> => {
  const now = await draw(page, shot);
  const kept = Bun.file(`${KEPT}/${shot.name}.png`);
  if (!(await kept.exists())) {
    if (update) await Bun.write(kept, now);
    return update ? null : `${shot.name}: no picture kept, run with --update`;
  }
  const before = Buffer.from(await kept.arrayBuffer()).toString("base64");
  const { share, sheet } = await compare(page, before, now.toString("base64"));
  if (share <= (ROUGH[shot.name] ?? SHARE)) return null;
  if (update) {
    await Bun.write(kept, now);
    return null;
  }
  await Bun.write(`${OUT}/${shot.name}.png`, Buffer.from(sheet, "base64"));
  return `${shot.name}: ${(share * 100).toFixed(1)}% of the picture differs`;
};

if (shots.length === 0) throw new Error(`no exhibit named ${wanted}`);
await mkdir(OUT, { recursive: true });
const server = await serve();
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  channel: process.env.CHROME ? undefined : "chromium",
  args: process.platform === "linux" ? [...SOFTWARE, ...LINUX] : SOFTWARE,
});
try {
  const queue = [...shots];
  const faults: string[] = [];
  await Promise.all(
    Array.from({ length: Math.min(TABS, queue.length) }, async () => {
      const page = await openTab(browser, server.url);
      await frames(page, 20);
      for (let s = queue.shift(); s; s = queue.shift()) {
        const fault = await judge(page, s);
        if (fault) faults.push(fault);
      }
    }),
  );
  for (const f of faults.sort()) console.error(f);
  console.log(`${shots.length - faults.length} of ${shots.length} shots match`);
  if (faults.length > 0) {
    console.error(
      `See ${OUT}/. If the change is wanted: bun run shots --update`,
    );
    process.exitCode = 1;
  }
} finally {
  await browser.close();
  server.stop();
}
