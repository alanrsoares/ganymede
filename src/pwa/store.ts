// The saved files of the game. Each is kept under its path and the hash of its
// contents, so two versions live side by side and share what is the same: a new
// version downloads only what changed.
//
// Which version is played is data here, not the browser's choice. The browser
// would swap versions when the app closes, and that can cost a saved run.

/** Path of each file, and the SHA-256 of its contents in base64. */
export type Files = Readonly<Record<string, string>>;

export interface Version {
  /** The sim it plays: a saved run opens only in the sim that wrote it. */
  readonly sim: string;
  /** Everything but the music. Saved before the version is offered. */
  readonly shell: Files;
  /** Large, so each track is saved when it is first needed. */
  readonly music: Files;
}

type Slot = "now" | "next";

/** The part of a browser `Cache` that is used here. */
export interface Shelf {
  match(key: string): Promise<Response | undefined>;
  put(key: string, res: Response): Promise<void>;
  delete(key: string): Promise<boolean>;
  keys(): Promise<readonly { readonly url: string }[]>;
}

const slotKey = (slot: Slot) => `version-${slot}`;
const keyOf = (files: Files, file: string) =>
  `${file}?v=${encodeURIComponent(files[file])}`;
const keysOf = ({ shell, music }: Version): string[] =>
  [shell, music].flatMap((fs) => Object.keys(fs).map((f) => keyOf(fs, f)));
const sameAs = (a: Version, b: Version) =>
  JSON.stringify(a) === JSON.stringify(b);

export const createStore = (
  shelf: Shelf,
  scope: string,
  get: (file: string, init: RequestInit) => Promise<Response>,
) => {
  const read = async (slot: Slot): Promise<Version | null> =>
    (await shelf.match(slotKey(slot)))?.json() ?? null;
  const write = (slot: Slot, version: Version) =>
    shelf.put(slotKey(slot), new Response(JSON.stringify(version)));

  /** A saved file, or one from the network that is then saved. It fails if the
   * host has other contents by now, as in the minutes after a deploy. */
  const file = async (files: Files, name: string): Promise<Response> => {
    const key = keyOf(files, name);
    const hit = await shelf.match(key);
    if (hit) return hit;
    const res = await get(name, {
      cache: "no-cache",
      integrity: `sha256-${files[name]}`,
    });
    if (res.status !== 200) throw new Error(`${name}: ${res.status}`);
    await shelf.put(key, res.clone());
    return res;
  };

  return {
    read,
    file,
    /** Save a version whole, then offer it. A download that breaks off keeps
     * what it has, and the next one goes on from there. */
    add: async (version: Version): Promise<void> => {
      await Promise.all(
        Object.keys(version.shell).map((f) => file(version.shell, f)),
      );
      const now = await read("now");
      if (!now) await write("now", version);
      else if (sameAs(now, version)) await shelf.delete(slotKey("next"));
      else await write("next", version);
    },
    /** Play the next version from now on. */
    take: async (): Promise<Version | null> => {
      const next = await read("next");
      if (!next) return null;
      await write("now", next);
      await shelf.delete(slotKey("next"));
      return next;
    },
    /** Drop each file that neither version has. */
    tidy: async (): Promise<void> => {
      const versions = [await read("now"), await read("next")];
      const kept = new Set(
        [
          ...[slotKey("now"), slotKey("next")],
          ...versions.flatMap((v) => (v ? keysOf(v) : [])),
        ].map((key) => new URL(key, scope).href),
      );
      const old = (await shelf.keys()).filter(({ url }) => !kept.has(url));
      await Promise.all(old.map(({ url }) => shelf.delete(url)));
    },
  };
};
