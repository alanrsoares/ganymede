// Capture the README hero straight from the live game — a real WebGPU frame,
// not a mockup. Boots Chromium on the real GPU without a window, drives the
// welcome splash into an Autobattle match, lets the fleets engage, and
// screenshots the running scene.
//
//   bun run hero                       # -> docs/hero.png (default CHAOS match)
//   CAP_PRESET=Standard bun run hero   # different preset
//   CAP_FRAMES=6 bun run hero          # burst mode: hero-0.png … for picking
//
// Needs the dev server up (`bun run dev`) and belt-webdriver, as openPage in
// scripts/lib/browser.ts says.
import { openPage } from "./lib/browser";

const URL = process.env.CAP_URL ?? "http://localhost:3000/";
const OUT = process.env.CAP_OUT ?? "docs/hero.png";
const PRESET = process.env.CAP_PRESET ?? "CHAOS"; // Duel | Standard | Chaos | Sandbox
const SETTLE = Number(process.env.CAP_SETTLE ?? 16000); // ms of combat before the shot
const FRAMES = Number(process.env.CAP_FRAMES ?? 1); // >1 = burst for frame-picking
const STEP = Number(process.env.CAP_STEP ?? 2500); // ms between burst frames

await using page = await openPage({ width: 1920, height: 1080 });
await page.step("goto", URL);
await page.step("wait-for", "canvas[data-drawn]");

// Welcome splash -> Autobattle setup -> chosen preset -> launch.
await page.step("click", "role=button:Autobattle");
await page.step("click", `text=${PRESET}`);
await page.step("click", "role=button:Launch Match");

// Camera settle + chrome fade + first engagements.
await Bun.sleep(SETTLE);

for (let i = 0; i < FRAMES; i++) {
  if (i > 0) await Bun.sleep(STEP);
  const path = FRAMES > 1 ? OUT.replace(/(\.png)?$/, `-${i}.png`) : OUT;
  await page.screenshot(path);
  console.log("hero ->", path);
}
