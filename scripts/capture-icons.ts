// Draw the app icons from `src/assets/app/icon.svg`. Run after an art change:
//   bun run icons      (needs `bunx playwright install chromium`)
import { chromium } from "playwright";

const DIR = "src/assets/app";
const svg = await Bun.file(`${DIR}/icon.svg`).text();
// A maskable icon may lose everything outside the middle 80%, so its art is
// drawn smaller on the same dark field.
const ICONS = [
  { file: "icon-192.png", size: 192, art: 1, radius: "22%" },
  { file: "icon-512.png", size: 512, art: 1, radius: "22%" },
  { file: "icon-maskable-512.png", size: 512, art: 0.86, radius: "0" },
  { file: "apple-touch-icon.png", size: 180, art: 1, radius: "0" },
];

const browser = await chromium.launch({
  executablePath: process.env.CAP_EXE, // default: the one Playwright installed
});
const page = await browser.newPage();
for (const { file, size, art, radius } of ICONS) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<style>body{margin:0;background:transparent}div{width:${size}px;height:${size}px;background:#04070a;border-radius:${radius};overflow:hidden;display:grid;place-items:center}svg{width:${art * 100}%;height:${art * 100}%}</style><div>${svg}</div>`,
  );
  await page.screenshot({ path: `${DIR}/${file}`, omitBackground: true });
}
await browser.close();
