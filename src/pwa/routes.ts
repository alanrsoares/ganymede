// Which saved file answers a request. Pure, so the rules are tested without a
// worker.

/** The page itself, as a file of the game. */
export const PAGE = "./";

export interface RouteInput {
  readonly method: string;
  readonly mode: string;
  readonly url: string;
  /** The worker's scope: the site root, with a trailing slash. */
  readonly scope: string;
  /** Path of each file of the game, relative to the scope. */
  readonly files: Readonly<Record<string, string>>;
}

/** The file to answer with, or null to leave the request to the network. */
export const fileFor = (r: RouteInput): string | null => {
  const url = new URL(r.url);
  const path = url.origin + url.pathname;
  if (r.method !== "GET" || !path.startsWith(r.scope)) return null;
  const file = path.slice(r.scope.length);
  if (r.mode === "navigate")
    return file === "" || file === "index.html" ? PAGE : null;
  return Object.hasOwn(r.files, file) ? file : null;
};
