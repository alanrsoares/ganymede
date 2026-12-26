// GPGPU parity + bench driver. Serves the harness page (Bun bundles the .ts +
// .wgsl text imports), opens it on the real GPU, runs window.__bench(), prints
// the JSON, tears down.
//
//   bun run scripts/gpgpu-bench.ts
//
// Needs belt-webdriver, as openPage in scripts/lib/browser.ts says.
import index from "../src/gpgpu/bench/index.html";
import { openPage } from "./lib/browser";

const server = Bun.serve({ port: 0, routes: { "/": index } });
{
  await using page = await openPage({ width: 400, height: 300 });
  await page.step("goto", server.url.href);
  const out = await page.evaluate(async () => {
    const bridge = window as unknown as { __bench?: () => Promise<unknown> };
    while (!bridge.__bench) await new Promise((r) => setTimeout(r, 50));
    return bridge.__bench();
  });
  console.log(JSON.stringify(out, null, 2));
}
server.stop(true);
