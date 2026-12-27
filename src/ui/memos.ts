// The memos that the player has had on the screen, each by the pilot who spoke
// it. The text counts and not the sound, so a player with no sound has them too.

import { type Kv, keepIds, keptIds, kv } from "~/drydock/env";
import type { Archetype } from "~/world";
import { clipOf, LINES, type LineId } from "./lines";

const KEY = "ganymede.memos.v1";

/** By the name of the clip, which holds the line and the pilot. */
export const heardMemos = (storage: Kv = kv): ReadonlySet<string> =>
  keptIds(KEY, storage);

/** Notes a line that is up. Call it each frame: it writes a memo only once. */
export const createMemoLog = (storage: Kv = kv) => {
  const heard = new Set(heardMemos(storage));
  return (line: LineId, pilot: Archetype): void => {
    const clip = clipOf(line, pilot);
    if (LINES[line].by !== "pilot" || heard.has(clip)) return;
    heard.add(clip);
    keepIds(KEY, heard, storage);
  };
};
