// Which sounds of a battle are heard, and as what.
import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import {
  admit,
  BATTLE,
  type BattleSound,
  heft,
  panOf,
  VOICES,
  voiceOf,
  WIDEST,
} from "~/runtime/crowd";
import {
  ARENA,
  BURST_EXPLOSION,
  BURST_IMPACT,
  BURST_MUZZLE,
  BURST_RITE,
  BURST_SHIELD,
  BURST_SIGN,
  type Burst,
  type ShotLook,
} from "~/world";

const PILOT = { x: 100, y: 200 };
const burst = (kind: number, more: Partial<Burst> = {}): Burst => ({
  id: 0,
  x: 100,
  y: 60,
  start: 0,
  variant: 0,
  kind,
  ...more,
});
const many = (n: number, kind: number) =>
  Array.from({ length: n }, () => burst(kind));
const quiet = () => 0;
const heard = (fresh: readonly Burst[], playing = quiet) =>
  admit(fresh, PILOT, playing).map((h) => h.sound);
const count = (sounds: readonly BattleSound[], sound: BattleSound) =>
  sounds.filter((s) => s === sound).length;

test("a Break is heard over the bullets it cancels", () => {
  const all = heard([
    ...many(39, BURST_SHIELD),
    burst(BURST_SIGN),
    ...many(5, BURST_EXPLOSION),
  ]);
  expect(all[0]).toBe("sign");
  expect(count(all, "kill")).toBe(BATTLE.kill.most);
  expect(count(all, "ward")).toBe(BATTLE.ward.most);
  // No kind of burst is without a sound, from the first to the last.
  for (let kind = BURST_EXPLOSION; kind <= BURST_RITE; kind++)
    expect(heard([burst(kind)])).toHaveLength(1);
});

test("a flash at the pilot is the pilot's gun, and once a salvo", () => {
  const own = burst(BURST_MUZZLE, { x: 104, y: 192 });
  expect(heard([own, own, own, burst(BURST_MUZZLE)])).toEqual(["gun", "spit"]);
  // An autobattle has no pilot.
  expect(admit([own], undefined, quiet)[0].sound).toBe("spit");
});

test("what already sounds leaves no room, and the largest body goes first", () => {
  const three = (sound: BattleSound) => (sound === "kill" ? 3 : 0);
  const [only, ...rest] = admit(
    [burst(BURST_EXPLOSION, { gore: 4 }), burst(BURST_EXPLOSION, { gore: 20 })],
    PILOT,
    three,
  );
  expect(rest).toEqual([]);
  expect(only).toMatchObject({ burst: { gore: 20 }, among: 3 });
  expect(heft(20).rate).toBeLessThan(heft(4).rate);
  expect(heft(20).gain).toBeGreaterThan(heft(4).gain);
  expect(heard(many(9, BURST_IMPACT))).toHaveLength(BATTLE.impact.most);
});

test("each gun of the pilot has a voice of its own, and it grows", () => {
  const own = (look: ShotLook) => burst(BURST_MUZZLE, { look });
  const cage = { arm: "cage", level: 1 } as const;
  const great = { ...cage, special: true };
  const [shot, ...rest] = admit([own(cage), own(great)], undefined, quiet);
  expect(rest).toEqual([]);
  expect(shot).toMatchObject({ sound: "gun", burst: { look: great } });
  const [young, old] = [1, 5].map((level) =>
    voiceOf("gun", own({ ...cage, level })),
  );
  expect(young.takes).toEqual(VOICES.cage.takes);
  expect(old.rate).toBeLessThan(young.rate);
  expect(old.gain).toBeGreaterThan(young.gain);
  // Another ship's flash has no look, and keeps the usual sound.
  expect(voiceOf("gun", burst(BURST_MUZZLE)).takes).toBe(BATTLE.gun.takes);
});

test("each take is a file", () => {
  for (const { takes } of [...Object.values(BATTLE), ...Object.values(VOICES)])
    for (const take of takes)
      expect(existsSync(`src/assets/audio/sfx/${take}.ogg`)).toBe(true);
});

test("a sound comes from its place on the screen", () => {
  const whole = { ...ARENA };
  try {
    Object.assign(ARENA, { x0: 40, w: 200, seen: 200 });
    expect(panOf(140, PILOT)).toBe(0);
    expect(panOf(40, PILOT)).toBe(-WIDEST);
    expect(panOf(190, PILOT)).toBeCloseTo(WIDEST / 2);
    expect(panOf(9999, undefined)).toBe(WIDEST);
    // A phone shows half of the field, and the half goes with the pilot.
    Object.assign(ARENA, { seen: 100 });
    expect(panOf(90, { x: 40, y: 0 })).toBe(0);
    expect(panOf(190, { x: 240, y: 0 })).toBe(0);
  } finally {
    Object.assign(ARENA, whole);
  }
});

test("one speaker loses less than 1 dB of a sound at the side", () => {
  const angle = ((WIDEST + 1) * Math.PI) / 4;
  const mono = (Math.cos(angle) + Math.sin(angle)) / Math.SQRT2;
  expect(20 * Math.log10(mono)).toBeGreaterThan(-1);
});
