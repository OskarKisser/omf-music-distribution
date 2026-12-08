import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { findNonWavTracks, looksLikeWavHeader } from "../lib/server/wav-header-check";

const enc = (s: string) => new TextEncoder().encode(s);
const WAV = enc("RIFF\0\0\0\0WAVEfmt ");
const MP3 = enc("ID3\x04\0\0\0\0\0\0\0\0");

function adminWith(rows: Array<{ index: number; file_path: string | null }>) {
  const q = {
    select: () => q,
    eq: () => q,
    order: async () => ({ data: rows, error: null })
  };
  return { from: () => q } as never;
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://abc.supabase.co";
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("looksLikeWavHeader", () => {
  it("узнаёт RIFF/WAVE и RF64, не узнаёт MP3", () => {
    expect(looksLikeWavHeader(WAV)).toBe(true);
    expect(looksLikeWavHeader(enc("RF64\0\0\0\0WAVE"))).toBe(true);
    expect(looksLikeWavHeader(MP3)).toBe(false);
    expect(looksLikeWavHeader(enc("RIFF"))).toBe(false);
  });
});

describe("findNonWavTracks", () => {
  const ok = "https://x.public.blob.vercel-storage.com/t1.wav";
  const mp3 = "https://x.public.blob.vercel-storage.com/t2.wav";

  it("возвращает номера треков, которые точно не WAV, и чужие хосты", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => new Response(url === ok ? WAV : MP3, { status: 206 }))
    );
    const bad = await findNonWavTracks(
      adminWith([
        { index: 0, file_path: ok },
        { index: 1, file_path: mp3 },
        { index: 2, file_path: "http://169.254.169.254/x" }
      ]),
      "r1"
    );
    expect(bad).toEqual([2, 3]);
  });

  it("сетевой сбой не блокирует отправку", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("timeout"); }));
    expect(await findNonWavTracks(adminWith([{ index: 0, file_path: ok }]), "r1")).toEqual([]);
  });
});
