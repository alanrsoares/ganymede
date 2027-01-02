// Production build for the WebGPU SPA.
//
// `bun build <html>` on the CLI does not apply the Tailwind plugin (that's only
// wired for the dev server via bunfig's [serve.static]), so a raw
// `@import "tailwindcss"` would ship uncompiled. This script runs the bundler
// through the Bun.build API with the plugin registered, then copies the runtime
// texture assets the sim fetches from the absolute /assets path at runtime.

import { $, type BuildConfig } from "bun";
import tailwind from "bun-plugin-tailwind";
import { buildPwa } from "./pwa";

const OUT = "dist";

await $`rm -rf ${OUT}`;

// Build label: the nearest tag, else the short commit (+`-dirty` if the tree has
// uncommitted changes). Inlined as the `__BUILD__` global so the welcome screen
// shows exactly what shipped instead of a hand-bumped package version.
const build =
  (
    await $`git describe --tags --always --dirty`.nothrow().quiet().text()
  ).trim() || "unknown";

// The git hash of the sim's folder: a build that leaves the sim alone can still
// open a run that an older build saved.
const sim =
  (await $`git rev-parse HEAD:src/world`.nothrow().quiet().text()).trim() ||
  build;

const bundle = async (page: string, naming?: BuildConfig["naming"]) => {
  const result = await Bun.build({
    entrypoints: [page],
    outdir: OUT,
    naming,
    plugins: [tailwind],
    minify: true,
    sourcemap: "linked",
    define: {
      __BUILD__: JSON.stringify(build),
      __SIM__: JSON.stringify(sim),
    },
  });
  if (!result.success) {
    for (const log of result.logs) console.error(log);
    process.exit(1);
  }
  return result;
};

const result = await bundle("src/index.html");
// The gallery has a folder of its own, which the service worker does not list:
// a player must not download it. Not `gallery/`, or `/gallery` opens the folder.
const file = "tools/[name]-[hash].[ext]";
const gallery = await bundle("src/gallery.html", { chunk: file, asset: file });

// Bun 1.4 dropped all but the first theme mix here, and every menu border went
// solid. `bun run` prefers the Bun in node_modules, so an old one can come back.
const outputs = [...result.outputs, ...gallery.outputs];
for (const css of outputs.filter((o) => o.path.endsWith(".css"))) {
  if (/--border:\s*color-mix/.test(await css.text())) continue;
  console.error(`${css.path}: the theme colours are gone (Bun ${Bun.version})`);
  process.exit(1);
}

// Textures load from an absolute `/assets/...` URL at runtime, so they must sit
// at the site root next to index.html.
await $`cp -R src/assets ${OUT}/assets`;

await buildPwa(OUT, sim);

console.log(`Built ${result.outputs.length} files → ${OUT}/ (+ assets)`);
