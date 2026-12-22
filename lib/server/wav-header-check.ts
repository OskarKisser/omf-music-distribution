import type { SupabaseClient } from "@supabase/supabase-js";
import { readableAudioUrl } from "@/lib/server/private-audio";
import { isAllowedStorageUrl } from "@/lib/storage-url-allowlist";

const HEAD_TIMEOUT_MS = 8000;

/** RIFF/RF64/BW64 … WAVE — первые 12 байт WAV. */
export function looksLikeWavHeader(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  const tag = String.fromCharCode(...bytes.slice(0, 4));
  const wave = String.fromCharCode(...bytes.slice(8, 12));
  return (tag === "RIFF" || tag === "RF64" || tag === "BW64") && wave === "WAVE";
}

type TrackFileVerdict = "wav" | "not-wav" | "unknown";

async function checkOne(url: string): Promise<TrackFileVerdict> {
  if (!isAllowedStorageUrl(url)) return "not-wav";
  try {
    const res = await fetch(await readableAudioUrl(url), {
      headers: { Range: "bytes=0-11" },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(HEAD_TIMEOUT_MS)
    });
    if (res.status === 404) return "not-wav";
    if (!res.ok) return "unknown";
    const buf = new Uint8Array(await res.arrayBuffer());
    return looksLikeWavHeader(buf.slice(0, 12)) ? "wav" : "not-wav";
  } catch {
    return "unknown";
  }
}

/**
 * Проверяет по первым байтам, что файлы треков действительно WAV.
 * Сетевые сбои не блокируют отправку (только лог): блокируем лишь то, что точно не WAV.
 * Возвращает номера треков (с 1), которые не прошли.
 */
export async function findNonWavTracks(admin: SupabaseClient, releaseId: string): Promise<number[]> {
  const { data, error } = await admin
    .from("tracks")
    .select("index, file_path")
    .eq("release_id", releaseId)
    .order("index", { ascending: true });
  if (error || !data) {
    console.error("[wav-check] tracks:", error?.message);
    return [];
  }
  const rows = data as Array<{ index: number; file_path: string | null }>;
  const verdicts = await Promise.all(
    rows.map(async (r) => ({ n: r.index + 1, v: r.file_path ? await checkOne(r.file_path) : ("not-wav" as const) }))
  );
  for (const { n, v } of verdicts) {
    if (v === "unknown") console.warn("[wav-check] не удалось проверить трек", releaseId, n);
  }
  return verdicts.filter((x) => x.v === "not-wav").map((x) => x.n);
}
