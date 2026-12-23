import type { SupabaseClient } from "@supabase/supabase-js";
import { list } from "@vercel/blob";
import { deleteApprovedReleaseAudio } from "@/lib/release-audio-cleanup.server";
import { privateAudioToken } from "@/lib/server/private-audio";

/**
 * WAV вышедших релизов живут ещё 30 дней после ссылки: площадка может попросить перезалить.
 * Когда ссылка выдана и файлы удалены — строки `release_logs` (отдельных колонок нет).
 */
const LINK_STAGE = "link_issued";
const PURGED_STAGE = "audio_purged";

export const KEEP_RELEASED_AUDIO_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Релизы старше уже точно обработаны; запас — на дни, когда удаление не удалось. */
const LOOKBACK_DAYS = 120;
/**
 * На бесплатном Vercel Blob всего 1 ГБ, и при переполнении загрузка блокируется у всех артистов.
 * Выше этого порога удаляем раньше срока, начиная с давно вышедших.
 */
const STORAGE_SOFT_LIMIT_BYTES = 700 * 1024 * 1024;

type LogRow = { release_id: string | null; stage: string; created_at: string };

/** Когда выдали ссылку релизам, у которых WAV ещё не удалены: от старых к новым. */
async function loadKept(
  admin: SupabaseClient,
  now: Date,
  releaseId?: string
): Promise<Array<{ releaseId: string; linkedAt: number }>> {
  const base = admin
    .from("release_logs")
    .select("release_id, stage, created_at")
    .in("stage", [LINK_STAGE, PURGED_STAGE]);
  const scoped = releaseId
    ? base.eq("release_id", releaseId)
    : base.gte("created_at", new Date(now.getTime() - LOOKBACK_DAYS * DAY_MS).toISOString());
  const { data, error } = await scoped.order("created_at", { ascending: true });
  if (error) throw new Error(`released audio: ${error.message}`);
  const rows = (data ?? []) as LogRow[];
  const purged = new Set(rows.filter((r) => r.stage === PURGED_STAGE).map((r) => r.release_id));
  const seen = new Map<string, number>();
  for (const r of rows) {
    if (r.stage !== LINK_STAGE || !r.release_id || purged.has(r.release_id) || seen.has(r.release_id)) continue;
    seen.set(r.release_id, new Date(r.created_at).getTime());
  }
  return [...seen].map(([id, linkedAt]) => ({ releaseId: id, linkedAt }));
}

async function writeLog(admin: SupabaseClient, releaseId: string, stage: string): Promise<boolean> {
  const { error } = await admin
    .from("release_logs")
    .insert({ release_id: releaseId, stage, status: "ready", error_message: null });
  if (error) console.error(`[released-audio] ${stage}:`, error.message);
  return !error;
}

/** Отметить выдачу ссылки: с этого дня считаются 30 дней. */
export function markLinkIssued(admin: SupabaseClient, releaseId: string): Promise<boolean> {
  return writeLog(admin, releaseId, LINK_STAGE);
}

/** До какого дня лежат WAV релиза со ссылкой; null — уже удалены. */
export async function releasedAudioKeptUntil(
  admin: SupabaseClient,
  releaseId: string,
  now: Date = new Date()
): Promise<string | null> {
  try {
    const kept = await loadKept(admin, now, releaseId);
    return kept[0] ? new Date(kept[0].linkedAt + KEEP_RELEASED_AUDIO_DAYS * DAY_MS).toISOString() : null;
  } catch (e) {
    console.error("[released-audio]", e instanceof Error ? e.message : e);
    return null;
  }
}

type StoredFile = { pathname: string; size: number };

async function listStore(token?: string): Promise<StoredFile[]> {
  const files: StoredFile[] = [];
  let cursor: string | undefined;
  do {
    const page = await list({ limit: 1000, cursor, ...(token ? { token } : {}) });
    files.push(...page.blobs);
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return files;
}

/** Файлы обоих хранилищ Blob: лимит у них общий на аккаунт. */
async function listAllBlobs(): Promise<StoredFile[]> {
  const stores: Array<Promise<StoredFile[]>> = [];
  if (process.env.BLOB_READ_WRITE_TOKEN?.trim()) stores.push(listStore());
  if (process.env.AUDIO_BLOB_READ_WRITE_TOKEN?.trim()) stores.push(listStore(privateAudioToken()));
  return (await Promise.all(stores)).flat();
}

const sumBytes = (files: StoredFile[]) => files.reduce((sum, f) => sum + f.size, 0);

/**
 * Удалить WAV релизов, у которых прошло 30 дней со ссылки. Если место в хранилище кончается —
 * ещё и самых давних из оставшихся, пока занятое не опустится ниже порога.
 */
export async function purgeReleasedAudio(
  admin: SupabaseClient,
  now: Date = new Date()
): Promise<{ purged: number; early: number; failed: number }> {
  const kept = await loadKept(admin, now);
  const cutoff = now.getTime() - KEEP_RELEASED_AUDIO_DAYS * DAY_MS;
  const out = { purged: 0, early: 0, failed: 0 };

  const purge = async (releaseId: string): Promise<boolean> => {
    const ok = (await deleteApprovedReleaseAudio(admin, releaseId)) && (await writeLog(admin, releaseId, PURGED_STAGE));
    if (ok) out.purged += 1;
    else out.failed += 1;
    return ok;
  };

  for (const r of kept.filter((k) => k.linkedAt < cutoff)) await purge(r.releaseId);

  const recent = kept.filter((k) => k.linkedAt >= cutoff);
  if (recent.length === 0) return out;
  // Список берём один раз и вычитаем сами: сразу после удаления хранилище может показать старый.
  const files = await listAllBlobs();
  let used = sumBytes(files);
  for (const r of recent) {
    if (used <= STORAGE_SOFT_LIMIT_BYTES) break;
    const own = sumBytes(files.filter((f) => f.pathname.split("/")[1] === r.releaseId));
    if (own > 0 && (await purge(r.releaseId))) {
      out.early += 1;
      used -= own;
    }
  }
  return out;
}
