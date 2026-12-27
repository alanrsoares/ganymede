// How long the built game takes to start, on a slow phone's processor and
// network. Run `bun run build` first.
//
//   bun run startup                # 4 times slower than this machine, on 4G
//   bun run startup --cpu=1        # as fast as this machine
import { join, normalize } from "node:path";
import { chromium } from "playwright";

const OUT = "dist/startup";
const arg = (name: string, or: number) =>
  Number(
    process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1] ?? or,
  );
const cpu = arg("cpu", 4);
const MBIT = 1e6 / 8;

// As the host does: the code goes out compressed.
using server = Bun.serve({
  port: 0,
  fetch: async (req) => {
    const path = normalize(new URL(req.url).pathname);
    const file = Bun.file(join("dist", path === "/" ? "index.html" : path));
    if (!(await file.exists())) return new Response(null, { status: 404 });
    const headers = { "content-type": file.type };
    if (!/\.(js|css|html)$/.test(file.name ?? "")) return new Response(file);
    return new Response(Bun.gzipSync(await file.bytes()), {
      headers: { ...headers, "content-encoding": "gzip" },
    });
  },
});

const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  args: ["--enable-unsafe-webgpu", "--use-angle=metal"],
});
const page = await browser.newPage({ viewport: { width: 844, height: 390 } });
const cdp = await page.context().newCDPSession(page);
await cdp.send("Network.enable");
await cdp.send("Network.emulateNetworkConditions", {
  offline: false,
  latency: 60,
  downloadThroughput: 9 * MBIT,
  uploadThroughput: 3 * MBIT,
});
await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });
await page.addInitScript(() => {
  const long: [number, number][] = [];
  Object.assign(window, { long });
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) long.push([e.startTime, e.duration]);
  }).observe({ type: "longtask", buffered: true });
  // The page notes it itself: the pictures below take their time.
  const ups: number[] = [];
  Object.assign(window, { ups });
  let was = false;
  const look = () => {
    const up = !!document.querySelector('[data-pad-root="title"]');
    if (up && !was) ups.push(performance.now());
    was = up;
    requestAnimationFrame(look);
  };
  look();
});
page.on("pageerror", (e) => console.error("[page]", e.message));
await page.goto(`${server.url}`, { waitUntil: "commit" });
for (const at of [300, 900, 1500, 2500, 4000]) {
  await page.waitForFunction((t) => performance.now() > t, at);
  await page.screenshot({ path: `${OUT}/${at}.png` });
}
const isUp = () => !document.querySelector("#loader:not(.loaded)");
await page.waitForFunction(isUp);
await page.waitForTimeout(2000);
// Then the first stage: from the press to the first frame of it.
await page.getByRole("button", { name: "Arcade", exact: true }).click();
await page.waitForTimeout(1500);
const press = await page.evaluate(() => {
  const start = [...document.querySelectorAll("button")].find((b) =>
    b.textContent?.includes("Start run"),
  );
  start?.click();
  return performance.now();
});
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/stage-400.png` });
await page.waitForFunction(isUp);
const stageAt = await page.evaluate(() => performance.now());
await page.waitForTimeout(3000);
await page.screenshot({ path: `${OUT}/stage.png` });
const seen = await page.evaluate(() => ({
  paint: performance.getEntriesByType("paint").map((e) => e.startTime),
  long: (window as unknown as { long: [number, number][] }).long,
  ups: (window as unknown as { ups: number[] }).ups,
}));
const ms = (n: number) => `${Math.round(n)} ms`;
console.log(`processor ${cpu} times slower, 9 Mbit/s`);
console.log("first paint     ", seen.paint.map(ms).join(", "));
console.log("title is up     ", ms(seen.ups[0]));
console.log("stage after it  ", ms(stageAt - press));
const freezes = (from: number, to: number) =>
  seen.long
    .filter(([at]) => at >= from && at < to)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([at, took]) => `${ms(took)} at ${ms(at)}`)
    .join(", ");
console.log("longest freezes ", freezes(0, press));
console.log("  in the stage  ", freezes(press, Infinity));
await browser.close();
