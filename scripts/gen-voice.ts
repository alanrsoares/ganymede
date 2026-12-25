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

const HOST = process.env.YAPPR_HOST ?? "ai.local";
const API = "http://127.0.0.1:8000"; // yappr listens only on its own box
const OUT = "src/assets/audio/voice";
// The same words give the same voice, so a change here means a new CONTROL:
// record every line again.
const DESIGN =
  "A calm middle-aged man on a military radio, with a low, dry, level voice. Close to the microphone, precise and unhurried. He gives orders without feeling, and is a little too gentle.";
// A narrow band, some grit, hiss while the channel is open, then one loudness.
const RADIO = [
  "[0:a]aresample=48000,silenceremove=start_periods=1:start_threshold=-45dB,highpass=f=380:p=2,lowpass=f=3000:p=2,acrusher=bits=9:mix=0.35,adelay=140,apad=pad_dur=0.22[v]",
  "[1:a]highpass=f=900,lowpass=f=4200[h]",
  "[v][h]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-17:TP=-2:LRA=7,aresample=48000[out]",
].join(";");

const ids = Object.keys(ORDERS) as OrderId[];
const asked = process.argv.slice(2);
const unknown = asked.filter((a) => !ids.some((id) => id === a));
if (unknown.length) throw new Error(`${unknown}: not one of ${ids.join(" ")}`);

const words = (s: string) =>
  s
    .toLowerCase()
    .match(/[a-z']+/g)
    ?.join(" ");

await mkdir(OUT, { recursive: true });
// One at a time: the box shares its GPU.
for (const id of ids.filter((i) => !asked.length || asked.includes(i))) {
  const text = ORDERS[id].text.replace(/^CONTROL: /, "");
  const wav = `${tmpdir()}/ganymede-${id}.wav`;
  const body = new Response(JSON.stringify({ text, design: DESIGN }));
  const spoken =
    await $`ssh ${HOST} ${`curl -fsS -X POST ${API}/synthesize -H 'content-type: application/json' --data-binary @-`} < ${body}`.quiet();
  await Bun.write(wav, spoken.stdout);
  const { text: heard }: { text: string } =
    await $`ssh ${HOST} ${`curl -fsS -F 'file=@-;filename=a.wav;type=audio/wav' ${API}/transcribe`} < ${Bun.file(wav)}`.json();
  if (words(heard) !== words(text))
    console.warn(`${id}: listen to it. Wanted "${text}", heard "${heard}"`);
  await $`ffmpeg -y -v error -i ${wav} -f lavfi -i anoisesrc=color=pink:amplitude=0.012:seed=7:r=48000 -filter_complex ${RADIO} -map [out] -ac 1 -c:a libopus -b:a 48k ${OUT}/${id}.ogg`;
  await $`rm ${wav}`;
  console.log(`${OUT}/${id}.ogg: ${text}`);
}
