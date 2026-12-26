// What the scripts that open the game in a browser share.

import type { Browser, LaunchOptions } from "playwright";

/** A port that nothing listens on now. */
const freePort = async (): Promise<number> => {
  const probe = Bun.serve({ port: 0, fetch: () => new Response() });
  const { port } = probe;
  await probe.stop(true);
  return port as number;
};

/** The dev server on a port of its own, so no script sees a stale bundle.
 * It is up when it has built the page at `path`. Hold it with `using`, and it
 * stops with the script, also when a browser cannot start. */
export const serve = async (path = "/", cwd = process.cwd()) => {
  const port = await freePort();
  const proc = Bun.spawn(["bun", "run", "src/server.ts"], {
    cwd,
    env: { ...process.env, PORT: String(port), NODE_ENV: "development" },
    stdout: "ignore",
    stderr: "ignore",
  });
  const url = `http://localhost:${port}`;
  const up = () =>
    fetch(url + path).then(
      (r) => r.ok,
      () => false,
    );
  // A server that lost its port ends, and another one would answer for it.
  for (let i = 0; i < 80 && proc.exitCode === null; i++) {
    if (await up()) return { url, [Symbol.dispose]: () => proc.kill() };
    await Bun.sleep(250);
  }
  proc.kill();
  throw new Error(`the dev server did not start on port ${port}`);
};

/** The real GPU without a window: a window would take the focus from whoever
 * works on this machine. The channel matters, because Playwright's default
 * for headless is a smaller browser that has no GPU. */
export const REAL_GPU: LaunchOptions = {
  executablePath: process.env.CHROME,
  channel: process.env.CHROME ? undefined : "chromium",
  headless: true,
  args: [
    "--enable-unsafe-webgpu",
    "--enable-features=Vulkan,WebGPU",
    ...(process.platform === "darwin" ? ["--use-angle=metal"] : []),
    "--hide-scrollbars",
    "--mute-audio",
  ],
};

export interface Picture {
  readonly name: string;
  readonly png: Buffer;
}

/** All the pictures on one sheet, each under its name. */
export const sheet = async (
  browser: Browser,
  pictures: readonly Picture[],
  path: string,
): Promise<void> => {
  const columns = Math.min(6, pictures.length);
  const side = Math.min(640, Math.floor(1980 / columns));
  const page = await browser.newPage({
    viewport: { width: columns * (side + 4), height: 200 },
  });
  const figures = pictures.map(
    ({ name, png }) =>
      `<figure style="margin:0;width:${side}px"><img style="width:100%" src="data:image/png;base64,${png.toString("base64")}"><br>${name}</figure>`,
  );
  await page.setContent(
    `<body style="margin:0;background:#222;color:#ccc;font:12px sans-serif;display:flex;flex-wrap:wrap;gap:4px">${figures.join("")}`,
  );
  await page.screenshot({ path, fullPage: true });
  await page.close();
};
