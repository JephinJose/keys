/** The only WAV the FP-30 plays from a stick: 44.1 kHz, 16-bit. A 48 kHz, 24-bit one stays silent. */
export const WAV_RATE = 44_100;
const HEADER = 44;

/** Two channels, whatever comes in: one channel plays on both sides. Too loud a song is turned down instead of clipped. */
export function encodeWav(channels: Float32Array[]): ArrayBuffer {
  const left = channels[0];
  const right = channels[1] ?? left;
  let peak = 1;
  for (const side of new Set([left, right])) for (let i = 0; i < side.length; i++) peak = Math.max(peak, Math.abs(side[i]));
  const bytes = left.length * 4;
  const buffer = new ArrayBuffer(HEADER + bytes);
  const view = new DataView(buffer);
  const text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) view.setUint8(at + i, s.charCodeAt(i)); };
  text(0, 'RIFF');
  view.setUint32(4, HEADER - 8 + bytes, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // plain PCM
  view.setUint16(22, 2, true);
  view.setUint32(24, WAV_RATE, true);
  view.setUint32(28, WAV_RATE * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, bytes, true);
  const gain = 32768 / peak;
  const sample = (x: number) => Math.max(-32768, Math.min(32767, Math.round(x * gain)));
  for (let i = 0, at = HEADER; i < left.length; i++, at += 4) {
    view.setInt16(at, sample(left[i]), true);
    view.setInt16(at + 2, sample(right[i]), true);
  }
  return buffer;
}

/** How long a WAV from encodeWav plays, in ms. */
export const wavLength = (wav: ArrayBuffer): number => ((wav.byteLength - HEADER) / (WAV_RATE * 4)) * 1000;

let last: Promise<unknown> = Promise.resolve();
/** Any song this browser can read, as a WAV the piano plays. One at a time: a whole song in memory is a lot for a phone. */
export function convertSong(file: Blob): Promise<ArrayBuffer> {
  const mine = last.then(() => convert(file));
  last = mine.catch(() => {});
  return mine;
}

async function convert(file: Blob): Promise<ArrayBuffer> {
  let audio: AudioBuffer;
  try {
    // Decoding brings the song to the rate of the context, so there is no second pass.
    audio = await new OfflineAudioContext(2, 1, WAV_RATE).decodeAudioData(await file.arrayBuffer());
  } catch {
    throw new Error('Keys cannot read this file. Use an MP3, M4A or WAV. Songs downloaded from Apple Music or Spotify are locked.');
  }
  return encodeWav(Array.from({ length: Math.min(2, audio.numberOfChannels) }, (_, i) => audio.getChannelData(i)));
}
