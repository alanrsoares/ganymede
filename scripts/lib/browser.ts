// What the scripts that open the game in a browser share.

import type { Browser, LaunchOptions } from "playwright";

/** The dev server on a port of its own, so no script sees a stale bundle.
 * It is up when it has built the page at `path`. */
export const serve = async (
  path = "/",
  { cwd = process.cwd(), port = 3900 + Math.floor(Math.random() * 90) } = {},
) => {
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
  for (let i = 0; i < 80 && !(await up()); i++) await Bun.sleep(250);
  return { url, stop: () => proc.kill() };
};

/** A window on the real GPU, off the visible desktop. */
export const REAL_GPU: LaunchOptions = {
  executablePath: process.env.CHROME,
  headless: false,
  args: [
    "--enable-unsafe-webgpu",
    "--enable-features=Vulkan,WebGPU",
    ...(process.platform === "darwin" ? ["--use-angle=metal"] : []),
    "--window-position=-4000,0",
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
