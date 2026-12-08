/**
 * Загрузка файлов релиза в Supabase Storage из браузера.
 *
 * Права на запись выдаёт сервер (`POST /api/releases/{id}/storage-upload`): он проверяет владельца,
 * удаляет старый файл и отдаёт одноразовую подписанную ссылку на конкретный путь. Сам файл идёт
 * из браузера прямо в Storage (мимо Vercel с его лимитом тела 4,5 МБ) через XMLHttpRequest — ради прогресса.
 * Anon-ключ на запись больше не нужен: политики Storage закрыты для чужих путей.
 */

import { releaseApiRequest } from "@/lib/api/release-client";

export type StorageUploadTicket = {
  ok: true;
  bucket: string;
  path: string;
  token: string;
  signedUrl: string;
  publicUrl: string;
};

export type StorageUploadTarget =
  | { kind: "artwork"; mime: string; size: number }
  | { kind: "track"; trackIndex: number; size: number };

/** Подписанная ссылка на загрузку файла своего черновика. */
export async function requestStorageUploadTicket(
  releaseId: string,
  target: StorageUploadTarget
): Promise<StorageUploadTicket> {
  return releaseApiRequest<StorageUploadTicket>(`/api/releases/${encodeURIComponent(releaseId)}/storage-upload`, {
    method: "POST",
    body: target
  });
}

function shouldRetryStorageUploadOnce(e: unknown): boolean {
  if (e && typeof e === "object" && "statusCode" in e) {
    const sc = Number((e as { statusCode?: unknown }).statusCode);
    if (Number.isFinite(sc)) {
      if (sc === 0 || sc === 408 || sc === 429 || (sc >= 500 && sc < 600)) return true;
    }
  }
  if (e instanceof Error) {
    const m = e.message;
    if (m.includes("Сетевая ошибка") || m.includes("Таймаут")) return true;
  }
  return false;
}

export type SignedUploadOptions = {
  signedUrl: string;
  file: File;
  contentType?: string;
  /** 0–100 */
  onProgress?: (percent: number) => void;
};

/** PUT по подписанной ссылке Storage (`/object/upload/sign/...?token=`), одна попытка. */
function uploadToSignedUrlOnce(options: SignedUploadOptions): Promise<void> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Загрузка с прогрессом доступна только в браузере."));
  }
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", options.signedUrl);
    xhr.timeout = 600000;
    // Ключ проекта нужен шлюзу Supabase; права на запись даёт только токен в ссылке.
    if (anonKey) xhr.setRequestHeader("apikey", anonKey);
    xhr.setRequestHeader("x-upsert", "true");
    const contentType =
      options.contentType || (options.file.type && options.file.type.length > 0 ? options.file.type : "application/octet-stream");
    xhr.setRequestHeader("Content-Type", contentType);

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && options.onProgress && ev.total > 0) {
        const pct = Math.round((ev.loaded / ev.total) * 100);
        /** До ответа сервера не показываем 100% — иначе на мобильных кажется, что всё ок, а потом 403/413/5xx. */
        options.onProgress(Math.max(0, Math.min(99, pct)));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        options.onProgress?.(100);
        resolve();
        return;
      }
      const rawBody = xhr.responseText || "";
      let message = `HTTP ${xhr.status}`;
      try {
        const parsed = JSON.parse(rawBody || "{}") as { message?: string; error?: string };
        message = parsed.message || parsed.error || message;
      } catch {
        message = xhr.statusText || message;
      }
      if (xhr.status === 413) message = "Файл слишком большой для хранилища. Выбери файл поменьше.";
      const err = new Error(message) as Error & { statusCode: number; responseBody: string };
      err.statusCode = xhr.status;
      err.responseBody = rawBody.slice(0, 800);
      reject(err);
    };

    xhr.onerror = () => reject(new Error("Сетевая ошибка при загрузке файла."));
    xhr.onabort = () => reject(new Error("Загрузка прервана."));
    xhr.ontimeout = () => reject(new Error("Таймаут загрузки (проверьте сеть или размер файла)."));

    xhr.send(options.file);
  });
}

/** С повтором при обрыве / 5xx (часто в Telegram WebView на первом заходе). */
export async function uploadToSignedStorageUrl(options: SignedUploadOptions): Promise<void> {
  const maxAttempts = 2;
  let last: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await uploadToSignedUrlOnce(options);
      return;
    } catch (e) {
      last = e;
      if (attempt < maxAttempts && shouldRetryStorageUploadOnce(e)) {
        await new Promise((r) => setTimeout(r, 450));
        continue;
      }
      throw e;
    }
  }
  throw last;
}

/** Удалить файлы прерванной отправки своего черновика (делает сервер). */
export async function cleanupReleaseStorage(releaseId: string, trackCount: number): Promise<void> {
  await releaseApiRequest<{ ok: true }>(`/api/releases/${encodeURIComponent(releaseId)}/storage-cleanup`, {
    method: "POST",
    body: { trackCount }
  });
}
