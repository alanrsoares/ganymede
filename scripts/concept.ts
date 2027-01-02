// Draw shots of docs/concept-art/prompts.md with Nano Banana, through agy.
//
//   bun run concept 2 3     # both at once → docs/concept-art/2-the-seraph.1.jpg
//
// A new take never overwrites an old one. A picture takes about a minute. The
// image quota is small (about five pictures in five hours), and `agy usage` does
// not show it. Needs `agy`, signed in.

import { copyFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const DIR = "docs/concept-art";
const MAX_REFS = 3; // the limit of agy's generate_image

const quoted = (text: string): string =>
  (text.match(/^>.*$/gm) ?? []).map((l) => l.replace(/^> ?/, "")).join("\n");

const [head, ...sections] = (await Bun.file(`${DIR}/prompts.md`).text()).split(
  /^### /m,
);
const style = quoted(head);

const draw = async (n: string): Promise<string> => {
  const shot = sections.find((s) => s.startsWith(`${n}. `));
  if (!shot || !style) throw new Error(`${n}: no such shot in prompts.md`);
  const title = shot.split("\n")[0].replace(/ \(.*/, "").split(": ").pop();
  const name = `${n}-${title?.replace(/^\d+\. /, "")}`
    .toLowerCase()
    .replaceAll(" ", "-");
  const listed = shot.match(/^References:[\s\S]*?\n\n/m)?.[0] ?? "";
  const refs = [...listed.matchAll(/`([^`]+)`/g)].map((m) => resolve(m[1]));
  if (refs.length > MAX_REFS) throw new Error(`${n}: over ${MAX_REFS} files`);
  for (const ref of refs)
    if (!(await Bun.file(ref).exists())) throw new Error(`${n}: no ${ref}`);

  const ask = `Generate exactly one image with Nano Banana, through your image generation tool or the image-generator subagent.
Aspect ratio 16:9, highest resolution available. Attach these files as reference images:
${refs.join("\n")}
Pass the prompt below to the image model VERBATIM and whole. Do not write code.
Then reply with the absolute path of the image file, or with the error verbatim.

--- PROMPT ---
${style}

${quoted(shot)}`;
  // It runs outside the repo, since this mode lets agy edit its own folder.
  const said =
    await Bun.$`agy --mode accept-edits --add-dir ${resolve("dist/look")} --add-dir ${resolve(DIR)} --print-timeout 5m -p ${ask}`
      .cwd(tmpdir())
      .nothrow() // its text says what went wrong
      .text();
  // The path can come bare, in backticks or as a Markdown link.
  const made = said.match(/\/[^\s)\]`]*\/brain\/[^\s)\]`]*\.(jpe?g|png)/);
  if (!made) throw new Error(`${n}: ${said.trim()}`);
  let take = 1;
  const file = () => `${DIR}/${name}.${take}.${made[1]}`;
  while (await Bun.file(file()).exists()) take++;
  await copyFile(made[0], file());
  return file();
};

const shots = process.argv.slice(2);
if (shots.length === 0) throw new Error("name a shot, such as 2");
const drawn = await Promise.allSettled(shots.map(draw));
for (const d of drawn)
  console.log(d.status === "fulfilled" ? d.value : String(d.reason));
if (drawn.some((d) => d.status === "rejected")) process.exit(1);
