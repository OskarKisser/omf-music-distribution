import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { del, list, put } from "@vercel/blob";
import { privateAudioToken, readableAudioUrl } from "@/lib/server/private-audio";

/** WAV, загруженные до приватного хранилища: открываются по прямой ссылке. */
export type PublicAudioFile = {
  url: string;
  pathname: string;
  size: number;
  /** null — файл не привязан ни к одному треку (промо, остатки): не переносим. */
  track: { id: string; release: string; status: string } | null;
};

const TRACK_PATH = /^\d+\/[0-9a-f-]{36}\/tracks\/\d+\.wav$/i;

export async function listPublicAudio(admin: SupabaseClient): Promise<PublicAudioFile[]> {
  const blobs: Array<{ url: string; pathname: string; size: number }> = [];
  let cursor: string | undefined;
  do {
    const page = await list({ limit: 1000, cursor });
    blobs.push(...page.blobs);
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);

  const urls = blobs.filter((b) => TRACK_PATH.test(b.pathname)).map((b) => b.url);
  const byUrl = new Map<string, PublicAudioFile["track"]>();
  if (urls.length > 0) {
    const { data, error } = await admin
      .from("tracks")
      .select("id, file_path, releases(title, artist_name, status)")
      .in("file_path", urls);
    if (error) throw new Error(error.message);
    type Rel = { title: string | null; artist_name: string | null; status: string };
    for (const t of (data ?? []) as unknown as Array<{ id: string; file_path: string; releases: Rel | null }>) {
      byUrl.set(t.file_path, {
        id: t.id,
        release: `${t.releases?.artist_name ?? "?"} - ${t.releases?.title ?? "?"}`,
        status: t.releases?.status ?? "?"
      });
    }
  }
  return blobs.map((b) => ({ url: b.url, pathname: b.pathname, size: b.size, track: byUrl.get(b.url) ?? null }));
}

async function read(url: string): Promise<Buffer> {
  const res = await fetch(await readableAudioUrl(url), { cache: "no-store", signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

/**
 * Переносит один файл: копия → сверка копии с оригиналом → ссылка в базе → удаление оригинала.
 * По одному: две копии всего архива не поместились бы в бесплатный лимит хранилища.
 */
export async function movePublicAudio(admin: SupabaseClient, file: PublicAudioFile): Promise<void> {
  if (!file.track) throw new Error("файл не привязан к треку");
  const original = await read(file.url);
  const copy = await put(file.pathname, original, {
    access: "private",
    token: privateAudioToken(),
    contentType: "audio/wav",
    addRandomSuffix: false,
    allowOverwrite: true,
    cacheControlMaxAge: 60
  });
  if (original.length !== file.size || sha(await read(copy.url)) !== sha(original)) {
    throw new Error("копия не совпала с оригиналом, оригинал на месте");
  }
  const { data, error } = await admin
    .from("tracks")
    .update({ file_path: copy.url })
    .eq("id", file.track.id)
    .eq("file_path", file.url)
    .select("id");
  if (error || (data ?? []).length !== 1) {
    throw new Error(`ссылка в базе не обновилась, оригинал на месте: ${error?.message ?? "трек изменился"}`);
  }
  await del(file.url);
}
