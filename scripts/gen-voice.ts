// Record the lines of the story (LINES in src/ui/lines.ts) with yappr, and give
// each speaker what carries their voice (lib/speakers.ts). Needs ffmpeg, and ssh
// to the box where yappr runs with a backend that clones voices.
//
//   bun run gen-voice              # the clips that are missing
//   bun run gen-voice end-1 ...    # these again: a line, or the clip of one hull
//
// Breeze's weights and what they say are for non-commercial use only.
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename } from "node:path";
import { $ } from "bun";
import {
  clipOf,
  isFor,
  isOwn,
  LINES,
  type Line,
  type LineId,
  lasts,
} from "~/ui/lines";
import { ARCHETYPES } from "~/world";
import { RATE } from "./lib/radio";
import { farFrom, heardAs, sayings, secondsOf, voiceOf } from "./lib/speakers";

const HOST = process.env.YAPPR_HOST ?? "ai.local";
const API = "http://127.0.0.1:8000"; // yappr listens only on its own box
const TAKES = "scripts/voices";
const OUT = "src/assets/audio/voice";
const TRIM =
  "silenceremove=start_periods=1:start_threshold=-45dB,highpass=f=70:p=2";
/** Links to try for each take. */
const LINKS = 8;

const clips = (Object.keys(LINES) as LineId[]).flatMap((id) =>
  ARCHETYPES.filter((hull) => isFor(id, hull))
    .slice(0, isOwn(id) ? ARCHETYPES.length : 1)
    .map((hull) => ({ id, hull, name: clipOf(id, hull) })),
);
const asked = process.argv.slice(2);
const unknown = asked.filter(
  (a) => !clips.some((c) => [c.id, c.name].includes(a)),
);
if (unknown.length)
  throw new Error(`no such line or clip: ${unknown.join(" ")}`);
const wanted = clips.filter((c) =>
  asked.length
    ? asked.includes(c.id) || asked.includes(c.name)
    : !existsSync(`${OUT}/${c.name}.ogg`),
);

type Voice = ReturnType<typeof voiceOf>;
type Clip = (typeof clips)[number];

// yappr reads the take from its own disk, so they go there for as long as it takes.
const box = (
  await $`ssh ${HOST} mktemp -d /tmp/gen-voice-XXXXXX`.text()
).trim();
const there = new Set<string>();
const send = async (take: string): Promise<string> => {
  const path = `${box}/${take}.wav`;
  if (!there.has(take))
    await $`ffmpeg -v error -i ${TAKES}/${take}.ogg -f wav - | ssh ${HOST} ${`cat > ${path}`}`;
  there.add(take);
  return path;
};

/** What a listener makes of a file. */
const hear = async (file: string): Promise<string> => {
  const { text } =
    await $`ssh ${HOST} ${`curl -fsS -F 'file=@-;filename=${basename(file)}' ${API}/transcribe`} < ${Bun.file(file)}`.json();
  return text;
};

const synthesize = async (text: string, voice: Voice, name: string) => {
  const wav = `${tmpdir()}/ganymede-${name}.wav`;
  const reference = {
    audio_path: await send(voice.take),
    transcript: voice.says,
  };
  const body = new Response(JSON.stringify({ text, reference }));
  const spoken =
    await $`ssh ${HOST} ${`curl -fsS -X POST ${API}/synthesize -H 'content-type: application/json' --data-binary @-`} < ${body}`.quiet();
  await Bun.write(wav, spoken.stdout);
  const heard = heardAs(await hear(wav));
  const pcm =
    await $`ffmpeg -v error -i ${wav} -af ${TRIM} -f f32le -ar ${RATE} -ac 1 -`.quiet();
  await $`rm ${wav}`;
  return { heard, take: new Float32Array(new Uint8Array(pcm.stdout).buffer) };
};

/** Each way to write the line that comes out clear, or else all of them: a short
 * one can be lost on the listener until the echo comes before it. */
async function* takesOf(text: string, voice: Voice, name: string) {
  const unclear: Float32Array<ArrayBuffer>[] = [];
  let clear = 0;
  for (const saying of new Set(sayings(text))) {
    const { heard, take } = await synthesize(saying, voice, name);
    if (heard !== heardAs(text)) {
      unclear.push(take);
      continue;
    }
    clear++;
    yield take;
  }
  if (!clear) yield* unclear;
}

/** Make the clip in `file` in one way after another, and say what is heard. */
async function* triesOf({ id, hull, name }: Clip, file: string) {
  const { by, text, voice: whose = hull }: Line = LINES[id];
  const voice = voiceOf(by, whose);
  const links = by === "control" || by === "fading" ? LINKS : 1;
  for await (const take of takesOf(text, voice, name))
    for (let link = 0; link < links; link++) {
      await voice.air(take, file, Bun.hash.crc32(`${name}/${link}`));
      yield await hear(file);
    }
}

/** Keep the clip that a listener understands best. A radio can break the wrong
 * word, and an echo can drown one. */
const record = async (clip: Clip) => {
  const { text, when } = LINES[clip.id];
  const kept = `${OUT}/${clip.name}.ogg`;
  const tried = `${tmpdir()}/ganymede-${clip.name}.ogg`;
  let best = { off: Number.POSITIVE_INFINITY, heard: "" };
  let shortest = Number.POSITIVE_INFINITY;
  for await (const heard of triesOf(clip, tried)) {
    const off = farFrom(heardAs(heard), heardAs(text));
    const seconds = secondsOf(tried);
    shortest = Math.min(shortest, seconds);
    // The text would go before the voice ends.
    if (off >= best.off || seconds * 52 > lasts(when)) continue;
    best = { off, heard };
    await $`cp ${tried} ${kept}`;
    if (off === 0) break;
  }
  await $`rm ${tried}`;
  if (best.off === Number.POSITIVE_INFINITY)
    throw new Error(
      `${clip.name}: no take is short enough, the best has ${shortest.toFixed(1)} s`,
    );
  if (best.off > 0)
    console.warn(
      `${clip.name}: listen to it. Wanted "${text}", heard "${best.heard}"`,
    );
  console.log(`${kept}: ${text}`);
};

await mkdir(OUT, { recursive: true });
// One at a time: the box shares its GPU.
for (const clip of wanted) await record(clip);
await $`ssh ${HOST} rm -r ${box}`;
