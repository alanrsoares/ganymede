// The progress of the player as one plain file, because Steam Cloud syncs
// files and cannot sync the browser's own database.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

/** What the file holds, or null: then the browser's own storage counts. */
export const readSaves = (file) => {
  try {
    const kept = JSON.parse(readFileSync(file, "utf8"));
    const plain =
      kept !== null &&
      typeof kept === "object" &&
      Object.values(kept).every((v) => typeof v === "string");
    return plain && !Array.isArray(kept) ? kept : null;
  } catch {
    return null;
  }
};

/** Write beside the file and swap, so a crash cannot leave half a save. */
export const writeSaves = (file, kept) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(`${file}.new`, JSON.stringify(kept));
  renameSync(`${file}.new`, file);
};
