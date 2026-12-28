import { basename } from "node:path";

// All that a script without a browser needs, and what a locked install reads.
const PARTS =
  "src scripts packages package.json bun.lock bunfig.toml tsconfig.json".split(
    " ",
  );

/** Run a script of this tree, as it stands on disk, on another machine that ssh
 * reaches without a password and that has bun and rsync. Gives its exit code.
 * Each worktree has its own copy there, so two of them never mix. */
export const runOn = async (
  host: string,
  script: string,
  args: readonly string[],
): Promise<number> => {
  const dir = `.cache/ganymede/${basename(process.cwd())}`;
  // A host that is off must fail here, and not hang.
  await Bun.$`ssh -o ConnectTimeout=8 -o BatchMode=yes ${host} mkdir -p ${dir}`;
  await Bun.$`rsync -a --delete --exclude node_modules --exclude dist ${PARTS} ${`${host}:${dir}/`}`;
  const words = [script, ...args].map((word) => Bun.$.escape(word)).join(" ");
  // It is a guest there, so it gives way to all other work.
  const run = `cd ${dir} && bun install --frozen-lockfile --silent && nice -n 15 bun run ${words}`;
  return Bun.spawn(["ssh", host, run], {
    stdio: ["ignore", "inherit", "inherit"],
  }).exited;
};
