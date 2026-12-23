import { describe, expect, it } from "vitest";
import { analyzeWav, type WavStats } from "@/lib/server/wav-analysis";
import { buildMaterialNotes, type TrackCheck } from "@/lib/material-check";
import type { ReleaseTrackRow } from "@/repositories/releases/types";

const RATE = 44100;
type Kind = "pcm16" | "pcm24" | "float32";

/** Стерео WAV из функции времени; `junk` — лишний блок перед звуком. */
function wav(kind: Kind, sec: number, f: (t: number) => number, junk = 0): Buffer {
  const bytes = { pcm16: 2, pcm24: 3, float32: 4 }[kind];
  const frames = Math.round(sec * RATE);
  const data = Buffer.alloc(frames * 2 * bytes);
  for (let i = 0; i < frames; i += 1) {
    const v = f(i / RATE);
    for (let c = 0; c < 2; c += 1) {
      const at = (i * 2 + c) * bytes;
      if (kind === "float32") data.writeFloatLE(v, at);
      else {
        const max = kind === "pcm16" ? 32767 : 8388607;
        data.writeIntLE(Math.max(-max - 1, Math.min(max, Math.round(v * max))), at, bytes);
      }
    }
  }
  const chunk = (id: string, body: Buffer) => {
    const head = Buffer.alloc(8);
    head.write(id, 0, "latin1");
    head.writeUInt32LE(body.length, 4);
    return Buffer.concat([head, body]);
  };
  const fmt = Buffer.alloc(16);
  fmt.writeUInt16LE(kind === "float32" ? 3 : 1, 0);
  fmt.writeUInt16LE(2, 2);
  fmt.writeUInt32LE(RATE, 4);
  fmt.writeUInt32LE(RATE * 2 * bytes, 8);
  fmt.writeUInt16LE(2 * bytes, 12);
  fmt.writeUInt16LE(bytes * 8, 14);
  const body = Buffer.concat([Buffer.from("WAVE"), ...(junk ? [chunk("JUNK", Buffer.alloc(junk))] : []), chunk("fmt ", fmt), chunk("data", data), chunk("LIST", Buffer.from("tail"))]);
  return chunk("RIFF", body);
}

async function* split(buf: Buffer, size: number) {
  for (let i = 0; i < buf.length; i += size) yield new Uint8Array(buf.subarray(i, i + size));
}
const sine = (amp: number) => (t: number) => amp * Math.sin(2 * Math.PI * 440 * t);

describe("analyzeWav", () => {
  it.each(["pcm16", "pcm24", "float32"] as Kind[])("%s: длина, пик, громкость и тишина не зависят от нарезки потока", async (kind) => {
    const file = wav(kind, 4, (t) => (t < 1 || t >= 3.5 ? 0 : sine(0.5)(t)), 3000);
    const whole = await analyzeWav(split(file, file.length));
    expect(whole.durationSec).toBeCloseTo(4, 3);
    expect(whole.peakDb).toBeCloseTo(-6.02, 1);
    expect(whole.rmsDb!).toBeGreaterThan(-11);
    expect(whole.rmsDb!).toBeLessThan(-8.5);
    expect(whole.leadSilenceSec).toBeCloseTo(1, 2);
    expect(whole.tailSilenceSec).toBeCloseTo(0.5, 2);
    expect(whole.clippedSpots).toBe(0);
    for (const size of [7, 1021, 65536]) expect(await analyzeWav(split(file, size))).toEqual(whole);
  });

  it("срезанная волна считается, пик float выше нуля виден", async () => {
    const clipped = await analyzeWav(split(wav("pcm16", 1, (t) => Math.max(-1, Math.min(1, sine(2)(t)))), 9999));
    expect(clipped.clippedSpots).toBeGreaterThan(800);
    expect((await analyzeWav(split(wav("float32", 1, sine(1.5)), 9999))).peakDb).toBeCloseTo(3.5, 1);
  });

  it("одинаковый звук — одинаковый отпечаток, даже если служебные блоки разные; тишина и мусор", async () => {
    const a = await analyzeWav(split(wav("pcm16", 1, sine(0.5)), 5000));
    const b = await analyzeWav(split(wav("pcm16", 1, sine(0.5), 500), 777));
    const c = await analyzeWav(split(wav("pcm16", 1, sine(0.4)), 5000));
    expect(b.hash).toBe(a.hash);
    expect(c.hash).not.toBe(a.hash);
    expect(await analyzeWav(split(wav("pcm16", 1, () => 0), 5000))).toMatchObject({ peakDb: null, rmsDb: null });
    await expect(analyzeWav(split(Buffer.from("<html>not a wav file</html>"), 5))).rejects.toThrow("не WAV");
  });
});

const good: WavStats = { durationSec: 150, peakDb: -0.5, rmsDb: -11, leadSilenceSec: 0.2, tailSilenceSec: 1, clippedSpots: 3, hash: "h" };
const track = (index: number, title: string, lyrics: string | null = "текст"): ReleaseTrackRow => ({ release_id: "r", index, title, explicit: false, file_path: "x", lyrics });
const stats = (index: number, extra: Partial<WavStats> = {}): TrackCheck => ({ index, stats: { ...good, hash: `h${index}`, ...extra } });
const rel = { lyrics: null, performance_language: "RU", tiktok_start_sec: 30 };

describe("buildMaterialNotes", () => {
  it("хороший материал — без замечаний", () => {
    expect(buildMaterialNotes(rel, [track(0, "A"), track(1, "B")], [stats(1), stats(0)])).toEqual([]);
  });

  it("замечания по звуку с названием трека", () => {
    const notes = buildMaterialNotes(
      rel,
      ["A", "B", "C", "D", "E", "F"].map((t, i) => track(i, t)),
      [
        stats(0, { leadSilenceSec: 5, tailSilenceSec: 12 }),
        stats(1, { hash: "h0" }),
        stats(2, { rmsDb: -30 }),
        stats(3, { clippedSpots: 500 }),
        stats(4, { peakDb: 2.3 }),
        { index: 5, error: "файл не прочитался" }
      ]
    );
    expect(notes).toEqual([
      "«A»: тишина в начале, 5 сек",
      "«A»: тишина в конце, 12 сек",
      "«B»: тот же файл, что и «A»",
      "«C»: тихий, средняя громкость -30 дБ",
      "«D»: похоже на перегруз: волна часто срезана, послушай",
      "«E»: перегруз: пик +2.3 дБ, при выгрузке срежется",
      "«F»: не удалось проверить WAV (файл не прочитался)"
    ]);
  });

  it("отрывок TikTok дальше конца", () => {
    expect(buildMaterialNotes({ ...rel, tiktok_start_sec: 200 }, [track(0, "A")], [stats(0)])[0]).toContain("трек короче");
    expect(buildMaterialNotes({ ...rel, tiktok_start_sec: 200 }, [track(0, "A"), track(1, "B")], [stats(0), stats(1, { durationSec: 240 })])).toEqual([]);
  });

  it("тексты: часть, ни одного, инструментал, старый общий текст", () => {
    const some = [track(0, "A"), track(1, "B", null)];
    const none = [track(0, "A", null), track(1, "B", " ")];
    const checks = [stats(0), stats(1)];
    expect(buildMaterialNotes({ ...rel, lyrics: "общий" }, some, checks)).toEqual(["Нет текста: «B»"]);
    expect(buildMaterialNotes(rel, none, checks)).toEqual(["Нет текстов ни у одного трека"]);
    expect(buildMaterialNotes({ ...rel, performance_language: "Instrumental" }, none, checks)).toEqual([]);
    expect(buildMaterialNotes({ ...rel, lyrics: "общий" }, none, checks)).toEqual([]);
  });
});
