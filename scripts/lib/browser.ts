// What the scripts that open the game in a browser share.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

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

interface Screen {
  readonly width: number;
  readonly height: number;
  readonly dpr?: number;
  readonly touch?: boolean;
}

interface Step {
  readonly ok: boolean;
  readonly value?: unknown;
  readonly error?: string;
}

/** Source that runs `fn` in a page. It can use only its argument. */
export const call = <A, R>(fn: (arg: A) => R, arg?: A): string =>
  `(${fn})(${JSON.stringify(arg)})`;

/** A page on the real GPU, with a profile of its own and no window: a window
 * would take the focus from whoever works on this machine. `before` runs ahead
 * of the page's own scripts. Hold it with `await using`.
 *
 * It needs belt-webdriver 0.20 on the PATH, or BELT=<path to one>. CHROME=<path>
 * picks another browser than the one belt finds. */
export const openPage = async (
  { width, height, dpr = 1, touch = false }: Screen,
  before = "",
) => {
  const dir = await mkdtemp(join(tmpdir(), "ganymede-page-"));
  const script = join(dir, "before.js");
  await Bun.write(script, before);
  const { CHROME, BELT = "belt-webdriver" } = process.env;
  const metal = process.platform === "darwin" ? ["--use-angle=metal"] : [];
  const flags = ["--enable-unsafe-webgpu", ...metal];
  const belt = Bun.spawn(
    [
      ...[BELT, "--repl", "--json", "--webgl", "--init-script", script],
      ...flags.flatMap((flag) => ["--browser-arg", flag]),
      ...(CHROME ? ["--browser", CHROME] : []),
    ],
    { stdin: "pipe", stdout: "pipe", stderr: "inherit" },
  );
  const lines = belt.stdout.pipeThrough(new TextDecoderStream()).getReader();
  let rest = "";
  const answer = async (): Promise<Step> => {
    while (!rest.includes("\n")) {
      const { done, value } = await lines.read();
      if (done) throw new Error("belt-webdriver ended before its answer");
      rest += value;
    }
    const end = rest.indexOf("\n");
    const step = JSON.parse(rest.slice(0, end));
    rest = rest.slice(end + 1);
    return step;
  };
  /** One step of `belt-webdriver --help`: a verb and its arguments. */
  const step = async (verb: string, ...args: (string | number)[]) => {
    const words = args.map((a) => JSON.stringify(String(a)));
    belt.stdin.write(`${[verb, ...words].join(" ")}\n`);
    belt.stdin.flush();
    const { ok, value, error } = await answer();
    if (!ok) throw new Error(`${verb}: ${error}`);
    return value;
  };
  await step("viewport", width, height, "--dpr", dpr);
  if (touch) await step("emulate", "touch", "on");
  return {
    step,
    evaluate: <A, R>(fn: (arg: A) => R, arg?: A) =>
      step("eval", `await ${call(fn, arg)}`) as Promise<Awaited<R>>,
    screenshot: (path: string) => step("screenshot", resolve(path)),
    [Symbol.asyncDispose]: async () => {
      // After a failed step belt is gone, and the step has said why.
      const said = await step("console", "--errors").catch(() => []);
      for (const line of said as string[])
        if (!line.startsWith("warning:")) console.error("[page]", line);
      belt.stdin.end();
      await belt.exited;
      await rm(dir, { recursive: true });
    },
  };
};

export type Page = Awaited<ReturnType<typeof openPage>>;

/** All the pictures on one sheet, each under its name. */
export const sheet = async (
  files: readonly string[],
  path: string,
): Promise<void> => {
  const columns = Math.min(6, files.length);
  const side = Math.min(640, Math.floor(1980 / columns));
  await using page = await openPage({
    width: columns * (side + 4),
    height: 200,
  });
  const figures = files.map(
    (file) =>
      `<figure style="margin:0;width:${side}px"><img style="width:100%" src="${encodeURIComponent(basename(file))}"><br>${basename(file, ".png")}</figure>`,
  );
  const html = join(dirname(resolve(path)), "sheet.html");
  await Bun.write(
    html,
    `<!doctype html><meta charset=utf-8><body style="margin:0;background:#222;color:#ccc;font:12px sans-serif;display:flex;flex-wrap:wrap;gap:4px">${figures.join("")}`,
  );
  await page.step("goto", `file://${html}`);
  await page.step("screenshot", resolve(path), "--full-page");
};
