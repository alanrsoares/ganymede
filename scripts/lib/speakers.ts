// Who speaks in the game, and what carries the voice. The story hangs on the
// difference: CONTROL comes over a bad radio, the pilot talks to a recorder, and
// a lock needs nothing, since it speaks inside the pilot's head.

import { readFileSync } from "node:fs";
import { $ } from "bun";
import type { Speaker } from "~/ui/lines";
import type { Archetype } from "~/world";
import { onRadio, RATE } from "./radio";

/** From a clean mono take at RATE to a finished clip. */
type Air = (
  take: Float32Array<ArrayBuffer>,
  clip: string,
  seed: number,
  /** Which try this is. An echo is fainter in each, so that it drowns no word. */
  link: number,
) => Promise<void>;

interface Voice {
  /** A take in scripts/voices that every line is cloned from. A description of a
   * voice drifts from one line to the next; a take holds it. */
  readonly take: string;
  /** What the take says. */
  readonly says: string;
  readonly air: Air;
}

const OPUS = ["-c:a", "libopus", "-b:a", "48k"];
const LEVEL = "loudnorm=I=-17:TP=-2:LRA=7,aresample=48000";

const ffmpeg = async (
  take: Float32Array<ArrayBuffer>,
  graph: string,
  clip: string,
) => {
  await $`ffmpeg -y -v error -f f32le -ar ${RATE} -ac 1 -i - -filter_complex ${`${graph}[out]`} -map [out] ${OPUS} ${clip} < ${new Response(take)}`;
};

/** The band of a cheap set, over the voice and the static alike. */
const radio: Air = (take, clip, seed) =>
  ffmpeg(
    onRadio(take, seed),
    `[0]highpass=f=420:p=2,lowpass=f=3300:p=2,${LEVEL}`,
    clip,
  );

/** A good link: a wide band, a little air, and nothing that breaks. */
const goodRadio: Air = (take, clip, seed) => {
  const long = take.length / RATE + 0.5;
  return ffmpeg(
    take,
    [
      "[0]highpass=f=190:p=2,lowpass=f=5200:p=2,acompressor=threshold=0.15:ratio=2.5:attack=8:release=180,volume=1.4,adelay=180[voice]",
      `anoisesrc=c=pink:a=0.012:d=${long}:r=${RATE}:seed=${seed % 65536},highpass=f=700,afade=t=in:d=0.08,afade=t=out:st=${long - 0.12}:d=0.12[air]`,
      `[voice][air]amix=inputs=2:duration=longest:normalize=0,${LEVEL}`,
    ].join(";"),
    clip,
  );
};

/** No link at all: closer than a radio can be. */
const close: Air = (take, clip) =>
  ffmpeg(take, `[0]highpass=f=70,apad=pad_dur=0.2,${LEVEL}`, clip);

/** A small recorder in a cockpit: a button at each end, the hum of the ship, and
 * nothing that breaks. It is the one voice with nothing between. */
const recorder: Air = (take, clip, seed) => {
  const long = take.length / RATE + 0.75;
  const button = (at: number, tone: number) =>
    `if(between(t,${at},${at + 0.05}),0.5*exp(-(t-${at})*170)*(sin(2*PI*${tone}*t)+0.7*(random(0)*2-1)),0)`;
  return ffmpeg(
    take,
    [
      "[0]highpass=f=140,lowpass=f=6800,acompressor=threshold=0.12:ratio=3:attack=6:release=160,volume=1.5,adelay=330[voice]",
      `anoisesrc=c=pink:a=0.02:d=${long}:r=${RATE}:seed=${seed % 65536},highpass=f=900[hiss]`,
      `aevalsrc='0.02*sin(2*PI*58*t)+0.012*sin(2*PI*117.3*t)*(1+0.4*sin(2*PI*0.7*t))':d=${long}:s=${RATE}[hum]`,
      `aevalsrc='${button(0.06, 1900)}+${button(long - 0.16, 1400)}':d=${long}:s=${RATE}[button]`,
      `[voice][hiss][hum][button]amix=inputs=4:duration=longest:normalize=0,${LEVEL}`,
    ].join(";"),
    clip,
  );
};

interface Mind {
  /** How the voice is turned down, and its two shadows against it: 1 is as recorded. */
  readonly pitch: number;
  readonly shadows: readonly [number, number];
  /** How loud the echo is that comes before each word. */
  readonly swell: number;
}

/** No device at all. Each word is heard coming before it is said, and two shadows
 * say it with it, one at each ear. */
const inTheHead =
  ({ pitch, shadows, swell }: Mind): Air =>
  (take, clip, _, link) => {
    const faint = 0.6 ** link;
    const turned = (by: number) =>
      `asetrate=${Math.round(RATE * by)},aresample=${RATE},atempo=${(1 / by).toFixed(4)}`;
    // The echo pads the end with silence, and the next voice would wait for it.
    const long = 1 + take.length / RATE / pitch + 0.4;
    const ear = (n: number, late: number, pan: string) =>
      `${turned(shadows[n])},adelay=${1000 + late},pan=stereo|${pan},volume=${0.42 * faint}`;
    return ffmpeg(
      take,
      [
        `[0]highpass=f=70,asetrate=${Math.round(RATE * pitch)},aresample=${RATE},asplit=4[dry][back][a][b]`,
        // Two echoes in a row make 64 of them, which is a room.
        `[back]apad=pad_dur=1.4,areverse,aecho=0.8:0.7:67|149|241|353|487|613|761:0.7|0.6|0.5|0.42|0.34|0.26|0.2,aecho=0.8:0.7:23|41|59|83|107|131|163:0.8|0.7|0.6|0.5|0.4|0.3|0.2,areverse,volume=${swell * faint},pan=stereo|c0=c0|c1=c0,adelay=0|11[before]`,
        "[dry]adelay=1000,pan=stereo|c0=c0|c1=c0[word]",
        `[a]${ear(0, 17, "c0=c0|c1=0.2*c0")}[left]`,
        `[b]${ear(1, 29, "c0=0.2*c0|c1=c0")}[right]`,
        `[word][before][left][right]amix=inputs=4:duration=longest:normalize=0,lowpass=f=7600,atrim=duration=${long},afade=t=out:st=${long - 0.3}:d=0.3,${LEVEL}`,
      ].join(";"),
      clip,
    );
  };

// How each take was made, with a `design` and no `reference`, for the day that
// one has to be made again:
// - control: "A calm middle-aged man on a military radio, with a low, dry, level
//   voice. Close to the microphone, precise and unhurried. He gives orders
//   without feeling, and is a little too gentle."
// - scout: "A young adult pilot with a light, soft, androgynous voice, talking
//   quietly to a small recorder. Careful, precise, close to the microphone, with
//   a small shake in the voice."
// - fighter: "A tired woman in her late thirties, talking quietly to a small
//   recorder in a cockpit. Low, close, slightly hoarse voice. Plain and honest,
//   she keeps her fear under control. Short pauses."
// - heavy: "A man in his fifties, a worn cargo pilot, talking quietly to a small
//   recorder late at night. Rough, warm, close voice. Plain words, slow, a little
//   out of breath."
// - interceptor: "A young woman, an ace pilot and a hunter, talking quietly to a
//   small recorder. Cool, sharp, bright alto voice. She speaks briskly, and each
//   word is cut clean and fully said. Controlled, proud and cold."
// - seraph: "A very clear, high, calm female voice with no breath and no feeling,
//   like a choir singer who speaks. Slow, even, distant and holy."
// - dreamer: "A very deep, slow, gentle old man who tells a child to sleep. Heavy,
//   warm and tired, but every word is spoken clearly and carefully. Close to the
//   ear."
// - home: "A warm, kind woman in her fifties at a mission desk, with a low, soft
//   alto voice. She smiles as she speaks. Calm, close and caring, each word clear."
// - valkyrie: "A woman of about thirty, an explorer, who talks quietly in a
//   cockpit. Clear, light, open voice, full of quiet wonder. Honest and calm, each
//   word clear."
// - dagon: "A deep, gravelly, ancient sea creature that speaks like a man. Very
//   low, thick, bubbling voice from the bottom of the throat. Slow, heavy, cold
//   and certain. Each word is clear."

const control = {
  take: "control",
  says: "Go down. Break what you find. They were lost before you came. Do not stop for the bones.",
};
const home = {
  take: "home",
  says: "Valkyrie one, this is home. We hear you. Take your time, and tell us what you see.",
};
/** Each hull has its own pilot, who sounds as the hull flies. */
const pilot = (hull: Archetype) => ({
  take: hull,
  says:
    hull === "interceptor"
      ? "Memo five. I hear singing. The radio is off. My aim is good, and I do not miss."
      : "Memo five. I hear singing. The radio is off.",
});

const VOICES: Record<Speaker, (hull: Archetype) => Voice> = {
  control: () => ({ ...control, air: radio }),
  clear: () => ({ ...control, air: close }),
  home: () => ({ ...home, air: goodRadio }),
  fading: () => ({ ...home, air: radio }),
  // CONTROL sends one line in this voice, so that one must sound like the rest.
  valkyrie: () => ({
    take: "valkyrie",
    says: "Ice, and stars. The ship flies well. I can see all the way down. It is beautiful.",
    air: goodRadio,
  }),
  inside: () => ({
    ...control,
    air: inTheHead({ pitch: 0.97, shadows: [0.5, 0.99], swell: 0.35 }),
  }),
  pilot: (hull) => ({ ...pilot(hull), air: recorder }),
  three: (hull) => ({ ...pilot(hull), air: recorder }),
  // It has no voice of its own, so it takes that of the pilot.
  elder: (hull) => ({
    ...pilot(hull),
    air: inTheHead({ pitch: 0.93, shadows: [0.84, 1.06], swell: 0.9 }),
  }),
  seraph: () => ({
    take: "seraph",
    says: "Valkyrie one. Valkyrie one. We see you.",
    air: inTheHead({ pitch: 1, shadows: [0.5, 1.498], swell: 0.5 }),
  }),
  dreamer: () => ({
    take: "dreamer",
    says: "Hush, little one. You will wake it.",
    air: inTheHead({ pitch: 0.97, shadows: [0.5, 0.99], swell: 0.2 }),
  }),
  dagon: () => ({
    take: "dagon",
    says: "The water here is mine. I hold it still. You are not drowned yet. Turn back.",
    air: inTheHead({ pitch: 0.97, shadows: [0.5, 0.74], swell: 0.3 }),
  }),
};

export const voiceOf = (by: Speaker, hull: Archetype): Voice =>
  VOICES[by](hull);

const COUNT: Record<string, string> = {
  ...Object.fromEntries(
    "zero one two three four five six seven eight nine ten eleven"
      .split(" ")
      .map((word, n) => [n, word]),
  ),
  14: "fourteen",
  20: "twenty",
  50: "fifty",
};

/** A line as it sounds: figures count as words, and "a sleep" is "asleep". */
export const heardAs = (text: string): string =>
  (
    text
      .toLowerCase()
      .replace(/\d+/g, (n) => COUNT[n] ?? n)
      .match(/[a-z]+/g) ?? []
  ).join("");

/** Seconds of an Opus file: the last page says how many samples came before. */
export const secondsOf = (path: string): number => {
  const file = readFileSync(path);
  return file.readUInt32LE(file.lastIndexOf("OggS") + 6) / 48000;
};

/** How many letters to change, add or drop to make one text of the other. */
export const farFrom = (a: string, b: string): number => {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (const [i, x] of [...a].entries()) {
    const next = [i + 1];
    for (const [j, y] of [...b].entries())
      next.push(
        Math.min(next[j] + 1, row[j + 1] + 1, row[j] + Number(x !== y)),
      );
    row = next;
  }
  return row[b.length];
};

/** Ways to write a line. The same text gives the same take, slurred or not, so
 * the stops are what can change. None has a "!": it makes a calm voice shout. */
export const sayings = (text: string): string[] => [
  text,
  text.replace(/\. (?=\w)/g, ", "),
  text.replace(/\. (?=\w)/, ", "),
  text.replace(/\. (?=\w)/g, "... "),
  text.replace(/\.$/, "?"),
  text.replace(" ", "... "),
  text.replace(/, (\w)/g, (_, c: string) => `. ${c.toUpperCase()}`),
  text.replace(/, /g, " "),
];
