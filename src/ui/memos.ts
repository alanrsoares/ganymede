// The memos that the player has had on the screen, each by the pilot who spoke
// it. The text counts and not the sound, so a player with no sound has them too.
// The codex lists them on the page of that pilot.

import { type Kv, keepIds, keptIds, kv } from "~/drydock/env";
import type { Archetype } from "~/world";
import { clipOf, endingOf, isFor, isMemo, LINES, type LineId } from "./lines";

const KEY = "ganymede.memos.v1";

/** By the name of the clip, which holds the line and the pilot. */
export const heardMemos = (storage: Kv = kv): ReadonlySet<string> =>
  keptIds(KEY, storage);

/** Notes a line that is up. Call it each frame: it writes a memo only once. */
export const createMemoLog = (storage: Kv = kv) => {
  const heard = new Set(heardMemos(storage));
  return (line: LineId, pilot: Archetype): void => {
    const clip = clipOf(line, pilot);
    if (!isMemo(line) || heard.has(clip)) return;
    heard.add(clip);
    keepIds(KEY, heard, storage);
  };
};

/** The story mode says some memos at another place, with the same clip. */
const isAgain = (id: LineId): boolean => "clip" in LINES[id];

/** The Elder recorded it, so no pilot left it. */
const NOT_THEIRS: LineId = "core-memo-8";
const ENDINGS = [endingOf(false), endingOf(true)];

/** What the player has of one pilot, in the order of the story, and if there is
 * more to hear. */
export const recorderOf = (
  hull: Archetype,
  storage: Kv = kv,
): { readonly memos: readonly LineId[]; readonly more: boolean } => {
  const heard = heardMemos(storage);
  const has = (id?: LineId) => !!id && heard.has(clipOf(id, hull));
  const all = (Object.keys(LINES) as LineId[]).filter(
    (id) =>
      isMemo(id) &&
      !isAgain(id) &&
      isFor(id, hull) &&
      id !== NOT_THEIRS &&
      // Memo one has two versions, and a page has one: the first, once heard.
      id !==
        (has("approach-memo-1")
          ? "approach-memo-1-follows"
          : "approach-memo-1"),
  );
  // Half an ending would give the rest of it away.
  const whole = ENDINGS.filter((lines) => has(lines.findLast(isMemo)));
  const memos = all.filter(
    (id) =>
      has(id) &&
      (LINES[id].when !== "ending" ||
        whole.some((lines) => lines.includes(id))),
  );
  return { memos, more: memos.length < all.length };
};
