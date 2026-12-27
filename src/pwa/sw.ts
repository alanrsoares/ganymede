// Service worker: the whole game offline. It saves each version of the game
// beside the one in play (store.ts), and the page decides when to change over.
//
// The worker itself is always the newest. If a version ever breaks before its
// page can ask for the next one, ship a worker that calls `take` in `activate`.

import { fileFor } from "./routes";
import { createStore, type Version } from "./store";

declare const __VERSION__: Version;

// The DOM lib has no worker types; this is the part we use.
interface Extendable extends Event {
  waitUntil(p: Promise<unknown>): void;
}
interface FetchLike extends Extendable {
  readonly request: Request;
  respondWith(r: Promise<Response>): void;
}
interface MessageLike extends Extendable {
  readonly data: unknown;
  readonly ports: readonly MessagePort[];
}
interface Worker {
  readonly registration: { readonly scope: string };
  readonly clients: { claim(): Promise<void> };
  skipWaiting(): Promise<void>;
  addEventListener(t: "install" | "activate", f: (e: Extendable) => void): void;
  addEventListener(t: "fetch", f: (e: FetchLike) => void): void;
  addEventListener(t: "message", f: (e: MessageLike) => void): void;
}
const sw = self as unknown as Worker;
const { scope } = sw.registration;

const FILES = "files";
/** The caches of the workers before this one, a whole copy for each version. */
const isOld = (cache: string) => /^(shell|music)-/.test(cache);

const store = caches
  .open(FILES)
  .then((shelf) => createStore(shelf, scope, (f, init) => fetch(f, init)));

let playing: Promise<Version> | null = null;
const current = (): Promise<Version> => {
  playing ??= store.then(async (s) => (await s.read("now")) ?? __VERSION__);
  return playing;
};

const serve = async (request: Request): Promise<Response> => {
  // Each page load asks again: the page may just have changed the version.
  if (request.mode === "navigate") playing = null;
  const { shell, music } = await current();
  const files = { ...shell, ...music };
  const { method, mode, url } = request;
  const file = fileFor({ method, mode, url, scope, files });
  if (file === null) return fetch(request);
  // Not saved, and the host has another version by now: better than nothing.
  return (await store).file(files, file).catch(() => fetch(request));
};

const warmMusic = async () => {
  const { music } = await current();
  // One at a time, so the game keeps the bandwidth it needs.
  for (const track of Object.keys(music))
    await (await store).file(music, track).catch(() => {});
};

sw.addEventListener("install", (e) => {
  const install = async () => {
    await (await store).add(__VERSION__);
    // The page of an old worker expects a new one to wait for its word.
    if (!(await caches.keys()).some(isOld)) await sw.skipWaiting();
  };
  e.waitUntil(install());
});

sw.addEventListener("activate", (e) => {
  const drop = async () => {
    const old = (await caches.keys()).filter(isOld);
    await Promise.all(old.map((k) => caches.delete(k)));
    await (await store).tidy();
    await sw.clients.claim();
  };
  e.waitUntil(drop());
});

sw.addEventListener("message", (e) => {
  const answer = async (question: "next" | "take") => {
    const s = await store;
    const next = await (question === "take" ? s.take() : s.read("next"));
    e.ports[0]?.postMessage(next?.sim ?? null);
  };
  if (e.data === "next" || e.data === "take") e.waitUntil(answer(e.data));
  if (e.data === "warm-music") e.waitUntil(warmMusic());
  // The word of an old page, see `install`.
  if (e.data === "update") e.waitUntil(sw.skipWaiting());
});

sw.addEventListener("fetch", (e) => {
  if (e.request.url.startsWith(scope)) e.respondWith(serve(e.request));
});
