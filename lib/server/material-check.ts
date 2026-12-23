import type { SupabaseClient } from "@supabase/supabase-js";
import type { TrackCheck } from "@/lib/material-check";
import { readableAudioUrl } from "@/lib/server/private-audio";
import { loadSubmittedAt } from "@/lib/server/release-submitted-at";
import { analyzeWav } from "@/lib/server/wav-analysis";
import { isAllowedStorageUrl } from "@/lib/storage-url-allowlist";
import type { ReleaseTrackRow } from "@/repositories/releases/types";

/** Цифры проверки лежат в `release_logs` (JSON в `error_message`): WAV скачиваем один раз на отправку. */
const STAGE = "material_check";
const PARALLEL = 3;

async function checkTrack(track: ReleaseTrackRow): Promise<TrackCheck> {
  const { index } = track;
  const url = track.file_path?.trim();
  if (!url || !isAllowedStorageUrl(url)) return { index, error: "нет файла" };
  try {
    const res = await fetch(await readableAudioUrl(url), {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(120_000)
    });
    if (!res.ok || !res.body) return { index, error: `хранилище ответило ${res.status}` };
    return { index, stats: await analyzeWav(res.body as unknown as AsyncIterable<Uint8Array>) };
  } catch (e) {
    console.error("[material-check]", track.release_id, index, e instanceof Error ? e.message : e);
    return { index, error: e instanceof Error && e.name === "TimeoutError" ? "долго скачивался" : "файл не прочитался" };
  }
}

async function loadCached(admin: SupabaseClient, releaseId: string, tracks: ReleaseTrackRow[]): Promise<TrackCheck[] | null> {
  const [{ data }, submitted] = await Promise.all([
    admin
      .from("release_logs")
      .select("error_message, created_at")
      .eq("release_id", releaseId)
      .eq("stage", STAGE)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    loadSubmittedAt(admin, [releaseId])
  ]);
  const row = data as { error_message: string | null; created_at: string } | null;
  if (!row?.error_message) return null;
  // Вернули и отправили снова — файлы могли поменяться.
  const submittedAt = submitted.get(releaseId);
  if (submittedAt && new Date(row.created_at) < new Date(submittedAt)) return null;
  try {
    const checks = JSON.parse(row.error_message) as TrackCheck[];
    return Array.isArray(checks) && checks.length === tracks.length ? checks : null;
  } catch {
    return null;
  }
}

export async function checkReleaseAudio(
  admin: SupabaseClient,
  releaseId: string,
  tracks: ReleaseTrackRow[]
): Promise<TrackCheck[]> {
  const cached = await loadCached(admin, releaseId, tracks);
  if (cached) return cached;

  const checks: TrackCheck[] = [];
  const queue = [...tracks];
  await Promise.all(
    Array.from({ length: PARALLEL }, async () => {
      for (let t = queue.shift(); t; t = queue.shift()) checks.push(await checkTrack(t));
    })
  );
  // Сбой сети не запоминаем: в следующий раз проверим заново.
  if (checks.length > 0 && checks.every((c) => "stats" in c)) {
    const { error } = await admin
      .from("release_logs")
      .insert({ release_id: releaseId, stage: STAGE, status: "ready", error_message: JSON.stringify(checks) });
    if (error) console.warn("[material-check] save:", error.message);
  }
  return checks;
}
