// Service worker: the whole game offline. The shell (page, code, sprites,
// effects) is saved at install under a name made from its contents. Music is
// large, so each track is saved when first played, or all at once when the page
// says the game is installed.
//
// A new version waits until the page asks for it, so code never changes in the
// middle of a run.

import { routeFor } from "./routes";

declare const __SHELL__: string[];
declare const __MUSIC__: string[];
declare const __SHELL_HASH__: string;
declare const __MUSIC_HASH__: string;

// The DOM lib has no worker types; this is the part we use.
interface Extendable extends Event {
  waitUntil(p: Promise<unknown>): void;
}
interface FetchLike extends Extendable {
  readonly request: Request;
  respondWith(r: Promise<Response>): void;
}
interface Worker {
  readonly registration: { readonly scope: string };
  readonly clients: { claim(): Promise<void> };
  skipWaiting(): Promise<void>;
  addEventListener(t: "install" | "activate", f: (e: Extendable) => void): void;
  addEventListener(t: "fetch", f: (e: FetchLike) => void): void;
  addEventListener(
    t: "message",
    f: (e: Extendable & { data: unknown }) => void,
  ): void;
}
const sw = self as unknown as Worker;

const SHELL = `shell-${__SHELL_HASH__}`;
const MUSIC = `music-${__MUSIC_HASH__}`;
const files = new Set(__SHELL__);

/** Cache first; a miss goes to the network and, for a full reply, is saved. */
const saved = async (cache: string, key: string): Promise<Response> => {
  const c = await caches.open(cache);
  const hit = await c.match(key);
  if (hit) return hit;
  const res = await fetch(key);
  if (res.status === 200) await c.put(key, res.clone()).catch(() => {});
  return res;
};

const warmMusic = async () => {
  // One at a time, so the game keeps the bandwidth it needs.
  for (const track of __MUSIC__) await saved(MUSIC, track).catch(() => {});
};

sw.addEventListener("install", (e) => {
  // `no-cache` checks with the server: the host lets old files live 10 minutes.
  const wanted = ["./", ...__SHELL__].map(
    (f) => new Request(f, { cache: "no-cache" }),
  );
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(wanted)));
});

sw.addEventListener("activate", (e) => {
  const drop = async () => {
    const old = (await caches.keys()).filter(
      (k) => /^(shell|music)-/.test(k) && k !== SHELL && k !== MUSIC,
    );
    await Promise.all(old.map((k) => caches.delete(k)));
    await sw.clients.claim();
  };
  e.waitUntil(drop());
});

sw.addEventListener("message", (e) => {
  if (e.data === "update") e.waitUntil(sw.skipWaiting());
  if (e.data === "warm-music") e.waitUntil(warmMusic());
});

sw.addEventListener("fetch", (e) => {
  const { method, mode, url } = e.request;
  const scope = sw.registration.scope;
  const route = routeFor({ method, mode, url, scope, shell: files });
  if (route === "network") return;
  const key = route === "page" ? scope : url.split(/[?#]/)[0];
  e.respondWith(saved(route === "music" ? MUSIC : SHELL, key));
});
