// The ways out of the page between two stages.

import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { ClearedStage } from "~/runtime/report";
import { WaysOut } from "~/ui/wayDown";
import {
  PATHS,
  type PathId,
  pathsOf,
  STAGE_FOUR,
  STAGE_THREE,
  type StageScript,
} from "~/world";

const page = (next: StageScript, paths: readonly PathId[]) => {
  const cleared: ClearedStage = {
    ...{ next, paths, locks: 2, said: null, grade: "A", score: 0 },
  };
  const html = renderToStaticMarkup(
    <WaysOut cleared={cleared} onGo={() => {}} onLeave={() => {}} />,
  );
  return {
    html,
    buttons: html
      .split("<button")
      .slice(1)
      .map((b) => b.replace(/^[^>]*>|<[^>]*>/g, "").trim()),
    /** Where the focus starts. */
    first: html.match(/<button[^>]*data-pad-first.*?<\/button>/g),
  };
};

test("the two bodies take the place of the way on", () => {
  const plain = page(STAGE_FOUR, []);
  expect(plain.buttons).toEqual(["Save and quit", "Go in"]);
  expect(plain.first?.join()).toContain("Go in");

  const [a, b] = pathsOf("heavy");
  const fork = page(STAGE_THREE, [a, b]);
  expect(fork.buttons).toHaveLength(3);
  expect(fork.buttons[0]).toBe("Save and quit");
  expect(fork.buttons[1]).toStartWith(PATHS[a].label);
  expect(fork.buttons[2]).toStartWith(PATHS[b].label);
  expect(fork.html).toContain("There is no way back.");
  expect(fork.html).not.toContain("Go down");
  expect(fork.first).toHaveLength(1);
  expect(fork.first?.join()).toContain(PATHS[a].label);
});
