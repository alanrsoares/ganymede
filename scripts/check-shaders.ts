// Checks the finished text of each shader (src/shaders/index.ts), and that every
// .wgsl file there is part of one. `vgpu check` finds bad syntax only, so a real
// GPU compiles each too, where there is one.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { init } from "vgpu/node";
import { shadersOf } from "./lib/studio";

const shaders = Object.entries(await shadersOf(process.cwd()));
const out = await mkdtemp(join(tmpdir(), "wgsl-"));

const check = async ([name, code]: readonly [string, string]) => {
  const file = join(out, `${name}.wgsl`);
  await Bun.write(file, code);
  const { exitCode, stdout, stderr } = await Bun.$`bun x vgpu check ${file}`
    .quiet()
    .nothrow();
  if (exitCode === 0) return null;
  return `${name} failed:\n${stderr.toString() || stdout.toString()}`;
};

const adapter = await init().catch(() => null);
if (!adapter) console.warn("no WebGPU adapter: syntax only");

const compile = async ([name, code]: readonly [string, string]) => {
  if (!adapter) return null;
  const module = adapter.device.gpu.createShaderModule({ code });
  const { messages } = await module.getCompilationInfo();
  const fault = messages.find(({ type }) => type === "error");
  if (!fault) return null;
  const line = code.split("\n")[fault.lineNum - 1];
  return `${name} failed: ${fault.message}\n${line}`;
};

const unused = async (file: string) => {
  const text = await Bun.file(join("src/shaders", file)).text();
  return shaders.some(([, code]) => code.includes(text))
    ? null
    : `${file} is in no shader: add it to src/shaders/index.ts`;
};

const files = [...new Bun.Glob("*.wgsl").scanSync("src/shaders")];
const faults = (
  await Promise.all([
    ...shaders.map(check),
    ...shaders.map(compile),
    ...files.map(unused),
  ])
).filter((fault) => fault !== null);
await rm(out, { recursive: true });
adapter?.dispose();

for (const fault of faults) console.error(fault);
if (faults.length > 0) process.exit(1);
console.log(`All ${shaders.length} shaders valid!`);
