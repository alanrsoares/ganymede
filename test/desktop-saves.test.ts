import { expect, test } from "bun:test";
import { mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
// @ts-expect-error: plain JavaScript, since Electron runs it as it is.
import { readSaves, writeSaves } from "../desktop/saves.mjs";

const place = () =>
  path.join(mkdtempSync(path.join(tmpdir(), "ganymede-")), "saves", "p.json");

test("progress comes back as it was written, with nothing left beside it", () => {
  const file = place();
  expect(readSaves(file)).toBeNull();
  writeSaves(file, { "ganymede.feats.v1": '["offering"]' });
  writeSaves(file, { "ganymede.feats.v1": '["offering","waking"]' });
  expect(readSaves(file)).toEqual({
    "ganymede.feats.v1": '["offering","waking"]',
  });
  expect(readdirSync(path.dirname(file))).toEqual(["p.json"]);
});

test("a broken file is no save, so it cannot wipe the progress", () => {
  const file = place();
  writeSaves(file, {});
  for (const text of ["", "{", "null", "[]", "7", '{"a":1}']) {
    writeFileSync(file, text);
    expect(readSaves(file)).toBeNull();
  }
});
