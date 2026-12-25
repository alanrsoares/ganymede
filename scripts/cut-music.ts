// Cut a finished track for the soundtrack: trim it and set its loudness. Its
// comment tag stays, since Suno's terms forbid hiding where a song came from.
// Needs ffmpeg.
//
//   bun run cut-music <song> <track> [from seconds]
//
// The end goes at the last sound, since the player crossfades the last seconds
// into the next track. The track must be in TRACKS (src/runtime/music.ts).
import { $ } from "bun";
import { TRACKS } from "~/runtime/music";

const LOUDNESS = -14.5; // LUFS, as loud as the tracks that were here before
const PEAK = -1; // dBTP, room for the encoder

const [song, name, from = "0"] = process.argv.slice(2);
const known: string[] = Object.values(TRACKS).flat();
if (!song || !known.includes(name ?? "")) {
  throw new Error(
    `bun run cut-music <song> <track> [from seconds]\n${known.join(" ")}`,
  );
}

/** What ffmpeg says about the song from `from` on, through `filter`. */
const hear = async (filter: string): Promise<string> => {
  const said =
    await $`ffmpeg -hide_banner -nostats -ss ${from} -i ${song} -af ${filter} -f null -`.quiet();
  return said.stderr.toString();
};
const last = (text: string, at: RegExp): number =>
  Number([...text.matchAll(at)].at(-1)?.[1] ?? Number.NaN);

const [quiet, loud] = await Promise.all([
  hear("silencedetect=n=-45dB:d=0.3"),
  hear("ebur128=peak=true"),
]);
const whole =
  Number(
    await $`ffprobe -v error -show_entries format=duration -of csv=p=0 ${song}`.text(),
  ) - Number(from);
const silentFrom = last(quiet, /silence_start: ([\d.]+)/g);
const silentTo = last(quiet, /silence_end: ([\d.]+)/g);
const end = silentFrom > 0 && !(silentTo < whole - 0.2) ? silentFrom : whole;

const now = last(loud, /I:\s+(-?[\d.]+) LUFS/g);
const peak = last(loud, /Peak:\s+(-?[\d.]+) dBFS/g);
const gain = Math.min(LOUDNESS - now, PEAK - peak);
if (!Number.isFinite(gain + end)) throw new Error("ffmpeg gave no numbers");

const out = `src/assets/audio/music/${name}.ogg`;
await $`ffmpeg -y -v error -ss ${from} -t ${end} -i ${song} -af volume=${gain.toFixed(2)}dB -map 0:a -c:a libopus -b:a 96k ${out}`;
console.log(
  `${out}: ${end.toFixed(1)} s, ${now} LUFS ${gain < 0 ? "" : "+"}${gain.toFixed(1)} dB`,
);
