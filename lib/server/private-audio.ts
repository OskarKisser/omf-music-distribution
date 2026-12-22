import { issueSignedToken, presignUrl } from "@vercel/blob";
import { createAdminDownloadPath } from "@/lib/admin-download-token";
import { isPrivateBlobUrl } from "@/lib/storage-url-allowlist";
import type { ReleaseTrackRow } from "@/repositories/releases.repo";

/**
 * WAV невышедших релизов в приватном хранилище Vercel Blob: адрес из базы сам по себе ничего не открывает,
 * читать файл можно только по временной ссылке, которую выдаёт сервер.
 * Включается `NEXT_PUBLIC_AUDIO_BLOB_ACCESS=private`; старые публичные адреса продолжают работать.
 */

const READ_TTL_MS = 60 * 60 * 1000;
/** Ссылка на прослушивание меняется раз в 6 часов: при опросе очереди плеер не должен начинать трек заново. */
const LISTEN_STEP_MS = 6 * 60 * 60 * 1000;

export function isAudioBlobPrivate(): boolean {
  return process.env.NEXT_PUBLIC_AUDIO_BLOB_ACCESS === "private";
}

/** Ключ приватного хранилища: оно отдельное от публичного, где лежат файлы промо. */
export function privateAudioToken(): string {
  const token = process.env.AUDIO_BLOB_READ_WRITE_TOKEN?.trim();
  if (!token) throw new Error("AUDIO_BLOB_READ_WRITE_TOKEN not configured");
  return token;
}

/** Адрес, по которому сервер может прочитать файл: для приватного — временный, остальные без изменений. */
export async function readableAudioUrl(url: string): Promise<string> {
  if (!isPrivateBlobUrl(url)) return url;
  const pathname = decodeURIComponent(new URL(url).pathname).replace(/^\/+/, "");
  const validUntil = Date.now() + READ_TTL_MS;
  const signed = await issueSignedToken({
    token: privateAudioToken(),
    pathname,
    operations: ["get"],
    validUntil
  });
  // Файл перезаписывается при замене трека, поэтому читаем мимо кэша.
  const { presignedUrl } = await presignUrl(signed, {
    operation: "get",
    pathname,
    access: "private",
    validUntil,
    useCache: false
  });
  return presignedUrl;
}

/** Админке вместо закрытого адреса отдаём подписанный путь прослушивания: `<audio>` не шлёт заголовков. */
export function withListenPaths(tracks: ReleaseTrackRow[], now = Date.now()): ReleaseTrackRow[] {
  const step = Math.floor(now / LISTEN_STEP_MS) * LISTEN_STEP_MS;
  return tracks.map((t) => {
    if (!t.file_path || !isPrivateBlobUrl(t.file_path)) return t;
    const path = createAdminDownloadPath(
      `/api/admin/releases/${t.release_id}/listen?trackIndex=${t.index}`,
      step,
      (2 * LISTEN_STEP_MS) / 1000
    );
    return path ? { ...t, file_path: path } : t;
  });
}
