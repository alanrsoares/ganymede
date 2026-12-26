// The game as it was at another commit, to put next to the one that you change.

import { exists, mkdir, rename, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { $ } from "bun";

/** The files of `ref`, on disk. A commit never changes, so a copy is kept. */
export const treeOf = async (ref: string): Promise<string> => {
  const sha = (
    await $`git rev-parse --verify ${`${ref}^{commit}`}`.text()
  ).trim();
  const tree = join(tmpdir(), "ganymede-trees", sha);
  if (await exists(tree)) return tree;
  const half = `${tree}.${process.pid}`;
  await mkdir(half, { recursive: true });
  await $`git archive ${sha} | tar -x -C ${half}`;
  await symlink(
    join(process.cwd(), "node_modules"),
    join(half, "node_modules"),
  );
  await rename(half, tree);
  return tree;
};
