import { createHash } from "node:crypto";

/** Что посчитали по одному WAV. */
export type WavStats = {
  durationSec: number;
  /** Пик, dBFS; у 32-бит float бывает выше 0; null — полная тишина. */
  peakDb: number | null;
  /** Средняя громкость (RMS) без пауз, dBFS; null — громких мест нет. */
  rmsDb: number | null;
  leadSilenceSec: number;
  tailSilenceSec: number;
  /** Сколько раз волна «срезана»: подряд CLIP_RUN и больше сэмплов на максимуме. */
  clippedSpots: number;
  /** Отпечаток звука без служебных полей файла: одинаковый — тот же трек. */
  hash: string;
};

const SILENCE = 0.001; // −60 dBFS
const FULL_SCALE = 0.9999;
const CLIP_RUN = 5;
/** Блоки тише −50 dBFS в громкость не входят: пауза не должна делать трек «тихим». */
const GATE_POWER = 1e-5;
const MAX_HEADER_BYTES = 4 * 1024 * 1024;

type Format = { channels: number; sampleRate: number; bytes: number; float: boolean; dataSize: number };

/** null — заголовок ещё не дочитан. */
function parseHeader(buf: Buffer): { format: Format; dataOffset: number } | null {
  if (buf.length < 12) return null;
  if (buf.toString("latin1", 0, 4) !== "RIFF" || buf.toString("latin1", 8, 12) !== "WAVE") throw new Error("не WAV");
  let format: Omit<Format, "dataSize"> | null = null;
  let pos = 12;
  while (pos + 8 <= buf.length) {
    const id = buf.toString("latin1", pos, pos + 4);
    const size = buf.readUInt32LE(pos + 4);
    const at = pos + 8;
    if (id === "data") {
      if (!format) throw new Error("нет блока fmt");
      return { format: { ...format, dataSize: size }, dataOffset: at };
    }
    if (id === "fmt ") {
      if (at + size > buf.length) return null;
      if (size < 16) throw new Error("короткий блок fmt");
      const tag = buf.readUInt16LE(at);
      const codec = tag === 0xfffe && size >= 40 ? buf.readUInt32LE(at + 24) : tag;
      const bits = buf.readUInt16LE(at + 14);
      const float = codec === 3;
      if (!(float ? bits === 32 : codec === 1 && (bits === 16 || bits === 24 || bits === 32))) {
        throw new Error("неизвестный формат звука");
      }
      format = { channels: buf.readUInt16LE(at + 2), sampleRate: buf.readUInt32LE(at + 4), bytes: bits / 8, float };
      if (format.channels < 1 || format.sampleRate < 1) throw new Error("неверный блок fmt");
    }
    pos = at + size + (size % 2);
  }
  return null;
}

function sampleReader(f: Format): (b: Buffer, at: number) => number {
  if (f.float) return (b, at) => b.readFloatLE(at) || 0;
  if (f.bytes === 2) return (b, at) => ((b[at] | (b[at + 1] << 8)) << 16 >> 16) / 32768;
  if (f.bytes === 3) return (b, at) => ((b[at] << 8 | b[at + 1] << 16 | b[at + 2] << 24) >> 8) / 8388608;
  return (b, at) => b.readInt32LE(at) / 2147483648;
}

const toDb = (v: number) => (v > 0 ? 20 * Math.log10(v) : null);

/** Считает WAV потоком: альбом целиком в память функции не помещается. */
export async function analyzeWav(chunks: AsyncIterable<Uint8Array>): Promise<WavStats> {
  let header: ReturnType<typeof parseHeader> = null;
  let rest: Buffer = Buffer.alloc(0);
  let read: ReturnType<typeof sampleReader> = () => 0;
  const hash = createHash("sha256");

  let left = 0;
  let frames = 0;
  let firstLoud = -1;
  let lastLoud = -1;
  let peak = 0;
  let clippedSpots = 0;
  let runs: number[] = [];
  let blockFrames = 0;
  let blockLen = 0;
  let blockSum = 0;
  let power = 0;
  let powerBlocks = 0;

  const closeBlock = () => {
    const mean = blockLen > 0 ? blockSum / blockLen : 0;
    if (mean > GATE_POWER) {
      power += mean;
      powerBlocks += 1;
    }
    blockSum = 0;
    blockLen = 0;
  };

  for await (const chunk of chunks) {
    let buf: Buffer = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    if (rest.length > 0) buf = Buffer.concat([rest, buf]);
    if (!header) {
      header = parseHeader(buf);
      if (!header) {
        if (buf.length > MAX_HEADER_BYTES) throw new Error("не найден звук в файле");
        rest = buf;
        continue;
      }
      buf = buf.subarray(header.dataOffset);
      const f = header.format;
      read = sampleReader(f);
      // Потоковые рекордеры пишут 0 или 0xFFFFFFFF: тогда звук — всё до конца файла.
      left = f.dataSize === 0 || f.dataSize === 0xffffffff ? Infinity : f.dataSize;
      runs = new Array<number>(f.channels).fill(0);
      blockFrames = Math.round(f.sampleRate * 0.4);
    }
    const { channels, bytes } = header.format;
    const frameBytes = channels * bytes;
    const usable = Math.min(buf.length, left);
    const whole = usable - (usable % frameBytes);
    hash.update(buf.subarray(0, whole));

    for (let at = 0; at < whole; at += frameBytes) {
      let loudest = 0;
      let sum = 0;
      for (let c = 0; c < channels; c += 1) {
        const v = Math.abs(read(buf, at + c * bytes));
        if (v > loudest) loudest = v;
        sum += v * v;
        if (v >= FULL_SCALE) {
          runs[c] += 1;
          if (runs[c] === CLIP_RUN) clippedSpots += 1;
        } else {
          runs[c] = 0;
        }
      }
      if (loudest > peak) peak = loudest;
      if (loudest > SILENCE) {
        if (firstLoud < 0) firstLoud = frames;
        lastLoud = frames;
      }
      blockSum += sum / channels;
      blockLen += 1;
      if (blockLen === blockFrames) closeBlock();
      frames += 1;
    }
    left -= whole;
    // Хвост неполного сэмпла копируем: сам кусок может быть большим.
    rest = left > 0 ? Buffer.from(buf.subarray(whole)) : Buffer.alloc(0);
    if (left < frameBytes) break;
  }
  if (!header) throw new Error("файл обрывается до звука");
  if (blockLen > 0) closeBlock();

  const rate = header.format.sampleRate;
  return {
    durationSec: frames / rate,
    peakDb: toDb(peak),
    rmsDb: toDb(Math.sqrt(powerBlocks > 0 ? power / powerBlocks : 0)),
    leadSilenceSec: (firstLoud < 0 ? frames : firstLoud) / rate,
    tailSilenceSec: firstLoud < 0 ? 0 : (frames - 1 - lastLoud) / rate,
    clippedSpots,
    hash: hash.digest("hex")
  };
}
