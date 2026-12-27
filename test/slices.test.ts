import { expect, test } from "bun:test";
import { inSlices } from "~/engine/slices";

test("long work is done in order, and others get a turn within it", async () => {
  const log: string[] = [];
  const slow = (name: string) => () => {
    const from = performance.now();
    while (performance.now() - from < 30);
    log.push(name);
  };
  const shares: number[] = [];
  setTimeout(() => log.push("page"));
  const work = inSlices([slow("a"), slow("b")], (s) => shares.push(s));
  await work;
  expect(log).toEqual(["a", "page", "b"]);
  expect(shares).toEqual([0.5, 1]);
  await inSlices([]);
});

test("a job that fails fails the whole", async () => {
  const fail = () => {
    throw new Error("no device");
  };
  expect(inSlices([fail])).rejects.toThrow("no device");
});
