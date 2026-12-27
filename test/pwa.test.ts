import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { padIsDeaf } from "~/pwa/app";
import { fileFor, PAGE, type RouteInput } from "~/pwa/routes";
import { createStore, type Shelf, type Version } from "~/pwa/store";
import { SPRITE_URLS } from "~/render/sprites";
import { MANIFEST } from "../scripts/pwa";

const SCOPE = "https://example.test/ganymede/";
const fileOf = (path: string, over: Partial<RouteInput> = {}) =>
  fileFor({
    method: "GET",
    mode: "cors",
    url: new URL(path, SCOPE).href,
    scope: SCOPE,
    files: { [PAGE]: "p", "main.js": "m" },
    ...over,
  });

describe("service worker routes", () => {
  test("the page opens from the cache, with or without a shortcut query", () => {
    for (const p of ["./", "index.html", "./?play=arcade"])
      expect(fileOf(p, { mode: "navigate" })).toBe(PAGE);
  });
  test("a file of the game comes from the cache", () => {
    expect(fileOf("main.js")).toBe("main.js");
  });
  test("everything else is left to the network", () => {
    expect(fileOf("main.js.map")).toBeNull();
    expect(fileOf("constructor")).toBeNull();
    expect(fileOf("other/", { mode: "navigate" })).toBeNull();
    expect(fileOf("main.js", { method: "POST" })).toBeNull();
    expect(fileOf("https://other.test/ganymede/main.js")).toBeNull();
  });
});

const version = (sim: string, code: string): Version => ({
  sim,
  shell: { "main.js": code, "hit.ogg": "same" },
  music: { "song.ogg": "tune" },
});
const setUp = (broken: string[] = []) => {
  const saved = new Map<string, Response>();
  const href = (key: string) => new URL(key, SCOPE).href;
  const shelf: Shelf = {
    match: async (key) => saved.get(href(key))?.clone(),
    put: async (key, res) => void saved.set(href(key), res),
    delete: async (key) => saved.delete(href(key)),
    keys: async () => [...saved.keys()].map((url) => ({ url })),
  };
  const asked: string[] = [];
  const store = createStore(shelf, SCOPE, async (file, { integrity }) => {
    if (broken.includes(file)) throw new TypeError("other contents");
    asked.push(`${file} ${integrity}`);
    return new Response(file);
  });
  return { store, saved, asked, broken };
};

describe("saved versions", () => {
  test("a new version downloads only what changed, and waits", async () => {
    const { store, asked } = setUp();
    await store.add(version("a", "one"));
    expect(asked).toEqual(["main.js sha256-one", "hit.ogg sha256-same"]);
    await store.add(version("b", "two"));
    expect(asked.slice(2)).toEqual(["main.js sha256-two"]);
    expect((await store.read("now"))?.sim).toBe("a");
    expect((await store.read("next"))?.sim).toBe("b");
    expect((await store.take())?.sim).toBe("b");
    expect((await store.read("now"))?.sim).toBe("b");
    expect(await store.take()).toBeNull();
  });
  test("a download that breaks off offers nothing, and goes on later", async () => {
    const { store, asked, broken } = setUp();
    await store.add(version("a", "one"));
    broken.push("main.js");
    const next = {
      ...version("b", "two"),
      shell: { "main.js": "two", x: "x" },
    };
    expect(store.add(next)).rejects.toThrow("other contents");
    await Bun.sleep(1);
    expect(await store.read("next")).toBeNull();
    broken.length = 0;
    await store.add(next);
    expect(asked.slice(2)).toEqual(["x sha256-x", "main.js sha256-two"]);
  });
  test("the version in play, shipped again, takes the offer back", async () => {
    const { store } = setUp();
    await store.add(version("a", "one"));
    await store.add(version("b", "two"));
    await store.add(version("a", "one"));
    expect(await store.read("next")).toBeNull();
  });
  test("only files that no version has are dropped", async () => {
    const { store, saved } = setUp();
    await store.add(version("a", "one"));
    await store.file(version("a", "one").music, "song.ogg");
    await store.add(version("b", "two"));
    await store.tidy();
    expect(saved.size).toBe(6); // two codes, the sound, the song, two versions
    await store.take();
    await store.tidy();
    expect(saved.size).toBe(4);
    expect([...saved.keys()].some((k) => k.includes("one"))).toBe(false);
  });
});

test("only an old Chromium on a Mac cannot read a pad when installed", () => {
  const ua = (os: string, version: number) =>
    `Mozilla/5.0 (${os}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${version}.0.0.0 Safari/537.36`;
  const mac = "Macintosh; Intel Mac OS X 10_15_7";
  expect(padIsDeaf(ua(mac, 152))).toBe(true);
  expect(padIsDeaf(ua(mac, 153))).toBe(false);
  expect(padIsDeaf(ua("Windows NT 10.0; Win64; x64", 152))).toBe(false);
  // Safari names no Chrome.
  expect(padIsDeaf(`Mozilla/5.0 (${mac}) Version/26.0 Safari/605`)).toBe(false);
});

test("every file the installed app names exists", () => {
  const named = [
    ...MANIFEST.icons.map((i) => i.src),
    ...MANIFEST.screenshots.map((s) => s.src),
    ...SPRITE_URLS,
    "assets/app/apple-touch-icon.png",
    "assets/app/share.jpg",
  ];
  expect(named.filter((f) => !existsSync(`src/${f}`))).toEqual([]);
});
