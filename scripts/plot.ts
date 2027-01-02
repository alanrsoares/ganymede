// Print the story as one run hears it, and what each line leans on
// (src/story/plot.ts). Words pick the route, in any order:
//
//   bun run plot                         # the stage mode, in the fighter
//   bun run plot story                   # the relay: each chapter has its pilot
//   bun run plot heavy bones mercy       # with marks (src/runtime/marks.ts)
//   bun run plot scout follows           # after another pilot fell
//
// It ends with 1 if a line leans on what nobody said, or if docs/stages.md
// quotes what nobody says.
import { MARKS, type Mark } from "~/runtime/marks";
import {
  linksOf,
  looseEnds,
  type Said,
  strayQuotes,
  walk,
  wornLinks,
} from "~/story/plot";
import { ARCHETYPES } from "~/world";

const words = process.argv.slice(2);
const marks = Object.keys(MARKS) as Mark[];
const known = ["story", "follows", ...marks, ...ARCHETYPES];
const unknown = words.filter((w) => !known.includes(w));
if (unknown.length) {
  console.error(`unknown: ${unknown.join(", ")}. Known: ${known.join(", ")}`);
  process.exit(1);
}

const said = walk({
  story: words.includes("story"),
  hull: ARCHETYPES.find((h) => words.includes(h)) ?? "fighter",
  marks: marks.filter((m) => words.includes(m)),
  follows: words.includes("follows"),
});

const print = (line: Said, before?: Said) => {
  if (line.stage !== before?.stage)
    console.log(`\n## ${line.stage}${line.pilot ? ` (${line.pilot})` : ""}\n`);
  const when = line.asked ? ", if asked" : "";
  console.log(`${line.by}${when}: ${line.text}  [${line.id}]`);
  for (const { says, from } of linksOf(line))
    console.log(`    "${says}" <- ${Object.keys(from).join(" or ")}`);
};
for (const [i, line] of said.entries()) print(line, said[i - 1]);

const doc = await Bun.file("docs/stages.md").text();
const faults = [...wornLinks(), ...looseEnds(said), ...strayQuotes(doc)];
console.log(`\n${said.length} lines, ${faults.length} faults`);
for (const fault of faults) console.error(fault);
process.exit(faults.length ? 1 : 0);
