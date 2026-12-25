import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { padIsDeaf } from "~/pwa/app";
import { type RouteInput, routeFor } from "~/pwa/routes";
import { SPRITE_URLS } from "~/render/sprites";
import { MANIFEST } from "../scripts/pwa";

const SCOPE = "https://example.test/ganymede/";
const route = (path: string, over: Partial<RouteInput> = {}) =>
  routeFor({
    method: "GET",
    mode: "cors",
    url: new URL(path, SCOPE).href,
    scope: SCOPE,
    shell: new Set(["main.js"]),
    ...over,
  });

describe("service worker routes", () => {
  test("the page opens from the cache, with or without a shortcut query", () => {
    for (const p of ["./", "index.html", "./?play=arcade"])
      expect(route(p, { mode: "navigate" })).toBe("page");
  });
  test("saved files and music come from their own caches", () => {
    expect(route("main.js")).toBe("shell");
    expect(route("assets/audio/music/menu-1.ogg")).toBe("music");
  });
  test("everything else is left to the network", () => {
    expect(route("main.js.map")).toBe("network");
    expect(route("other/", { mode: "navigate" })).toBe("network");
    expect(route("main.js", { method: "POST" })).toBe("network");
    expect(route("https://other.test/ganymede/main.js")).toBe("network");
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
