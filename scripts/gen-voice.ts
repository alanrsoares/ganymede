// Record the lines of the story (LINES in src/ui/lines.ts) with yappr, and give
// each speaker what carries their voice (lib/speakers.ts). Needs ffmpeg, and ssh
// to the box where yappr runs with a backend that clones voices.
//
//   bun run gen-voice              # the clips that are missing
//   bun run gen-voice end-1 ...    # these again: a line, or the clip of one hull
//
// Breeze's weights and what they say are for non-commercial use only. Before the
// game is sold, record every line again with a voice that may be.
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename } from "node:path";
import { $ } from "bun";
import { clipOf, isOwn, LINES, type LineId } from "~/ui/lines";
import { ARCHETYPES } from "~/world";
import { RATE } from "./lib/radio";
import { heardAs, sayings, voiceOf } from "./lib/speakers";

const HOST = process.env.YAPPR_HOST ?? "ai.local";
const API = "http://127.0.0.1:8000"; // yappr listens only on its own box
const TAKES = "scripts/voices";
const OUT = "src/assets/audio/voice";
const TRIM =
  "silenceremove=start_periods=1:start_threshold=-45dB,highpass=f=70:p=2";
/** Links to try before a person has to listen: a radio can break the wrong word. */
const LINKS = 8;

const clips = (Object.keys(LINES) as LineId[]).flatMap((id) =>
  (isOwn(id) ? ARCHETYPES : ARCHETYPES.slice(0, 1)).map((hull) => ({
    id,
    hull,
    name: clipOf(id, hull),
  })),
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

/** The first way to write the line that comes out clear, or else the plain one. */
const speak = async (text: string, voice: Voice, name: string) => {
  const wav = `${tmpdir()}/ganymede-${name}.wav`;
  const reference = {
    audio_path: await send(voice.take),
    transcript: voice.says,
  };
  const say = async (saying: string) => {
    const body = new Response(JSON.stringify({ text: saying, reference }));
    const spoken =
      await $`ssh ${HOST} ${`curl -fsS -X POST ${API}/synthesize -H 'content-type: application/json' --data-binary @-`} < ${body}`.quiet();
    await Bun.write(wav, spoken.stdout);
    return heardAs(await hear(wav)) === heardAs(text);
  };
  let clear = false;
  for (const saying of sayings(text)) if (!clear) clear = await say(saying);
  if (!clear) await say(text);
  const pcm =
    await $`ffmpeg -v error -i ${wav} -af ${TRIM} -f f32le -ar ${RATE} -ac 1 -`.quiet();
  await $`rm ${wav}`;
  return new Float32Array(new Uint8Array(pcm.stdout).buffer);
};

await mkdir(OUT, { recursive: true });
// One at a time: the box shares its GPU.
for (const { id, hull, name } of wanted) {
  const { by, text } = LINES[id];
  const voice = voiceOf(by, hull);
  const clip = `${OUT}/${name}.ogg`;
  const take = await speak(text, voice, name);
  let heard = "";
  let link = 0;
  do {
    await voice.air(take, clip, Bun.hash.crc32(`${name}/${link++}`));
    heard = await hear(clip);
  } while (
    by === "control" &&
    link < LINKS &&
    heardAs(heard) !== heardAs(text)
  );
  if (heardAs(heard) !== heardAs(text))
    console.warn(`${name}: listen to it. Wanted "${text}", heard "${heard}"`);
  console.log(`${clip}: ${text}`);
}
await $`ssh ${HOST} rm -r ${box}`;
