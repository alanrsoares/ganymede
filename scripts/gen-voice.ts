// Record CONTROL's lines (ORDERS in src/ui/orders.ts) with yappr, and put them
// on the radio. Needs ffmpeg, and ssh to the box where yappr runs with a backend
// that designs voices.
//
//   bun run gen-voice [order ...]        # default: every line
//
// Breeze's weights and what they say are for non-commercial use only. Before the
// game is sold, record every line again with a voice that may be.
import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { $ } from "bun";
import { ORDERS, type OrderId } from "~/ui/orders";
import { onRadio, RATE } from "./lib/radio";

const HOST = process.env.YAPPR_HOST ?? "ai.local";
const API = "http://127.0.0.1:8000"; // yappr listens only on its own box
const OUT = "src/assets/audio/voice";
// The same words give the same voice, so a change here means a new CONTROL:
// record every line again.
const DESIGN =
  "A calm middle-aged man on a military radio, with a low, dry, level voice. Close to the microphone, precise and unhurried. He gives orders without feeling, and is a little too gentle.";
const TAKE =
  "silenceremove=start_periods=1:start_threshold=-45dB,highpass=f=300:p=2";
/** The band of a cheap set, over the voice and the static alike. */
const BAND =
  "highpass=f=420:p=2,lowpass=f=3300:p=2,loudnorm=I=-17:TP=-2:LRA=7,aresample=48000";

const ids = Object.keys(ORDERS) as OrderId[];
const asked = process.argv.slice(2);
const unknown = asked.filter((a) => !ids.some((id) => id === a));
if (unknown.length) throw new Error(`${unknown}: not one of ${ids.join(" ")}`);

const words = (s: string) =>
  s
    .toLowerCase()
    .match(/[a-z']+/g)
    ?.join(" ");

/** Links to try before a person has to listen: some break the wrong word. */
const LINKS = 8;

/** Put a take on the radio, and say what a listener makes of the clip. */
const air = async (take: Float32Array, clip: string, seed: number) => {
  const aired = new Response(onRadio(take, seed));
  await $`ffmpeg -y -v error -f f32le -ar ${RATE} -ac 1 -i - -af ${BAND} -c:a libopus -b:a 48k ${clip} < ${aired}`;
  const { text }: { text: string } =
    await $`ssh ${HOST} ${`curl -fsS -F 'file=@-;filename=a.ogg;type=audio/ogg' ${API}/transcribe`} < ${Bun.file(clip)}`.json();
  return text;
};

await mkdir(OUT, { recursive: true });
// One at a time: the box shares its GPU.
for (const id of ids.filter((i) => !asked.length || asked.includes(i))) {
  const text = ORDERS[id].text.replace(/^CONTROL: /, "");
  const wav = `${tmpdir()}/ganymede-${id}.wav`;
  const body = new Response(JSON.stringify({ text, design: DESIGN }));
  const spoken =
    await $`ssh ${HOST} ${`curl -fsS -X POST ${API}/synthesize -H 'content-type: application/json' --data-binary @-`} < ${body}`.quiet();
  await Bun.write(wav, spoken.stdout);
  const pcm =
    await $`ffmpeg -v error -i ${wav} -af ${TAKE} -f f32le -ar ${RATE} -ac 1 -`.quiet();
  await $`rm ${wav}`;
  const take = new Float32Array(new Uint8Array(pcm.stdout).buffer);
  const clip = `${OUT}/${id}.ogg`;
  let heard = "";
  for (let link = 0; link < LINKS && words(heard) !== words(text); link++)
    heard = await air(take, clip, Bun.hash.crc32(`${id}/${link}`));
  if (words(heard) !== words(text))
    console.warn(`${id}: listen to it. Wanted "${text}", heard "${heard}"`);
  console.log(`${clip}: ${text}`);
}
