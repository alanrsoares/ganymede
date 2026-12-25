export const SR = 48000;

const HEAD = 44;

/** A 16-bit PCM WAV file of these channels, as loud as they are. */
export const toWav = (channels: readonly Float32Array[]): Uint8Array => {
  const [first] = channels;
  const size = first.length * channels.length * 2;
  const bytes = new Uint8Array(HEAD + size);
  const dv = new DataView(bytes.buffer);
  const tag = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) dv.setUint8(at + i, s.charCodeAt(i));
  };
  tag(0, "RIFF");
  dv.setUint32(4, 36 + size, true);
  tag(8, "WAVE");
  tag(12, "fmt ");
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, channels.length, true);
  dv.setUint32(24, SR, true);
  dv.setUint32(28, SR * 2 * channels.length, true);
  dv.setUint16(32, 2 * channels.length, true);
  dv.setUint16(34, 16, true);
  tag(36, "data");
  dv.setUint32(40, size, true);
  let at = HEAD;
  for (let i = 0; i < first.length; i++)
    for (const c of channels) {
      dv.setInt16(at, Math.max(-1, Math.min(1, c[i])) * 32767, true);
      at += 2;
    }
  return bytes;
};
