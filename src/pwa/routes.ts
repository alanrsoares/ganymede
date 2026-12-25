// How the service worker answers a request. Pure, so the rules are tested
// without a worker.

export type Route = "page" | "shell" | "music" | "network";

export interface RouteInput {
  method: string;
  mode: string;
  url: string;
  /** The worker's scope: the site root, with a trailing slash. */
  scope: string;
  /** Files saved at install, relative to the scope. */
  shell: ReadonlySet<string>;
}

export const routeFor = (r: RouteInput): Route => {
  const url = new URL(r.url);
  const path = url.origin + url.pathname;
  if (r.method !== "GET" || !path.startsWith(r.scope)) return "network";
  const file = path.slice(r.scope.length);
  if (r.mode === "navigate")
    return file === "" || file === "index.html" ? "page" : "network";
  if (r.shell.has(file)) return "shell";
  return file.startsWith("assets/audio/music/") ? "music" : "network";
};
