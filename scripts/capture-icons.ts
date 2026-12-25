// Draw the app icons with `scripts/icon.frag`. Run after an art change:
//   bun run icons      (needs `bunx playwright install chromium`)
import { chromium } from "playwright";

const DIR = "src/assets/app";
const frag = await Bun.file("scripts/icon.frag").text();
// A maskable icon may lose everything outside the middle 80%, so its art is
// drawn smaller, on more sky.
const ICONS = [
  { file: "icon-192.png", size: 192, art: 1, radius: "22%" },
  { file: "icon-512.png", size: 512, art: 1, radius: "22%" },
  { file: "icon-maskable-512.png", size: 512, art: 0.82, radius: "0" },
  { file: "apple-touch-icon.png", size: 180, art: 1, radius: "0" },
];

type Job = readonly [frag: string, size: number, art: number, radius: string];

const draw = ([frag, size, art, radius]: Job) => {
  document.body.style.cssText = "margin:0;background:transparent";
  document.body.innerHTML = `<canvas width="${size}" height="${size}" style="display:block;border-radius:${radius}"></canvas>`;
  const canvas = document.querySelector("canvas");
  const gl = canvas?.getContext("webgl2", { preserveDrawingBuffer: true });
  const program = gl?.createProgram();
  if (!gl || !program) throw new Error("no WebGL2");
  const add = (type: number, source: string) => {
    const shader = gl.createShader(type);
    if (!shader) throw new Error("no shader");
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    const log = gl.getShaderInfoLog(shader);
    if (log) throw new Error(log);
    gl.attachShader(program, shader);
  };
  add(
    gl.VERTEX_SHADER,
    `#version 300 es
    void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0, 1); }`,
  );
  add(gl.FRAGMENT_SHADER, frag);
  gl.linkProgram(program);
  gl.useProgram(program);
  gl.uniform1f(gl.getUniformLocation(program, "uSize"), size);
  gl.uniform1f(gl.getUniformLocation(program, "uArt"), art);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.finish();
};

const browser = await chromium.launch({
  executablePath: process.env.CAP_EXE, // default: the one Playwright installed
});
const page = await browser.newPage();
for (const { file, size, art, radius } of ICONS) {
  await page.setViewportSize({ width: size, height: size });
  await page.evaluate<void, Job>(draw, [frag, size, art, radius]);
  await page.screenshot({ path: `${DIR}/${file}`, omitBackground: true });
}
await browser.close();
