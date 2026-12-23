/**
 * Resumable WAV upload to Supabase Storage via TUS.
 */

import { MAX_WAV_MB } from "@/lib/storage-buckets";
import { requestStorageUploadTicket } from "@/lib/storage-upload-client";
import { getTelegramApiAuthHeaders } from "@/lib/telegram";

function getSupabasePublicConfig(): { url: string; anonKey: string } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL и NEXT_PUBLIC_SUPABASE_ANON_KEY обязательны для загрузки файлов."
    );
  }
  return { url, anonKey };
}

/**
 * WAV в Supabase Storage по TUS (докачка при обрыве). Права на путь выдаёт сервер одноразовой подписью
 * (`/api/releases/{id}/storage-upload`), anon-ключом писать в бакет больше нельзя.
 */
async function uploadReleaseTrackFileViaTus(
  releaseId: string,
  trackIndex: number,
  file: File,
  onProgress?: (percent: number) => void
): Promise<string> {
  const { url, anonKey } = getSupabasePublicConfig();
  const ticket = await requestStorageUploadTicket(releaseId, { kind: "track", trackIndex, size: file.size });

  // Библиотека нужна только в режиме Supabase Storage — не тянем её на каждый экран.
  const { Upload } = await import("tus-js-client");

  await new Promise<void>((resolve, reject) => {
    const upload = new Upload(file, {
      endpoint: `${url.replace(/\/$/, "")}/storage/v1/upload/resumable/sign`,
      retryDelays: [0, 1000, 3000, 5000],
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      chunkSize: 6 * 1024 * 1024,
      headers: {
        apikey: anonKey,
        "x-signature": ticket.token,
        "x-upsert": "true"
      },
      metadata: {
        bucketName: ticket.bucket,
        objectName: ticket.path,
        contentType: "audio/wav",
        cacheControl: "3600"
      },
      onProgress(bytesUploaded, bytesTotal) {
        if (!bytesTotal || bytesTotal <= 0) return;
        const pct = Math.round((bytesUploaded / bytesTotal) * 100);
        onProgress?.(Math.min(100, Math.max(0, pct)));
      },
      onError(error) {
        const status = (error as { originalResponse?: { getStatus?: () => number } | null })
          .originalResponse?.getStatus?.();
        if (status === 413) {
          reject(
            new Error(
              `Файл слишком большой для хранилища (лимит ${MAX_WAV_MB} МБ). Сожми WAV или выбери файл поменьше.`
            )
          );
          return;
        }
        reject(error);
      },
      onSuccess() {
        onProgress?.(100);
        resolve();
      }
    });

    upload.start();
  });
  return ticket.publicUrl;
}

/** Куда грузить WAV: "blob" (Vercel Blob), "s3" (S3-совместимое хранилище) или null (Supabase Storage). */
function getExternalAudioStorage(): "blob" | "s3" | null {
  const v = process.env.NEXT_PUBLIC_AUDIO_STORAGE;
  return v === "blob" || v === "s3" ? v : null;
}

/** Прямая загрузка WAV в Vercel Blob: токен выдаёт наш сервер, файл идёт из браузера (с прогрессом). */
async function uploadReleaseTrackFileToVercelBlob(
  objectPath: string,
  releaseId: string,
  trackIndex: number,
  file: File,
  onProgress?: (percent: number) => void
): Promise<string> {
  const { upload } = await import("@vercel/blob/client");
  try {
    const blob = await upload(objectPath, file, {
      // Приватное хранилище включается вместе с AUDIO_BLOB_READ_WRITE_TOKEN на сервере.
      access: process.env.NEXT_PUBLIC_AUDIO_BLOB_ACCESS === "private" ? "private" : "public",
      handleUploadUrl: "/api/releases/audio-blob-token",
      clientPayload: JSON.stringify({ releaseId, trackIndex }),
      headers: getTelegramApiAuthHeaders(),
      contentType: "audio/wav",
      multipart: file.size > 20 * 1024 * 1024,
      onUploadProgress: ({ percentage }) => {
        onProgress?.(Math.min(99, Math.max(0, Math.round(percentage))));
      }
    });
    onProgress?.(100);
    return blob.url;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/too large|maximum|size/i.test(msg)) {
      throw new Error(`Файл слишком большой (лимит ${MAX_WAV_MB} МБ). Сожми WAV или выбери файл поменьше.`);
    }
    if (/unauthor|forbidden|доступ/i.test(msg)) {
      throw new Error("Нет доступа к загрузке. Открой приложение из Telegram заново и попробуй ещё раз.");
    }
    if (/suspend|blocked|quota|limit/i.test(msg)) {
      throw new Error("Хранилище временно недоступно: исчерпан бесплатный лимит. Напиши в поддержку.");
    }
    throw new Error(`Не получилось загрузить файл: ${msg}`);
  }
}

/** Прямая загрузка WAV в S3-совместимое хранилище по presigned URL (с прогрессом). */
async function uploadReleaseTrackFileToS3(
  releaseId: string,
  trackIndex: number,
  file: File,
  onProgress?: (percent: number) => void
): Promise<string> {
  const res = await fetch("/api/releases/audio-upload-url", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json", ...getTelegramApiAuthHeaders() },
    body: JSON.stringify({ releaseId, trackIndex, sizeBytes: file.size })
  });
  const json = (await res.json().catch(() => null)) as {
    ok?: boolean;
    uploadUrl?: string;
    publicUrl?: string;
    error?: string;
  } | null;
  if (!res.ok || !json?.ok || !json.uploadUrl || !json.publicUrl) {
    throw new Error(json?.error || "Не получилось подготовить загрузку файла. Попробуй ещё раз.");
  }
  const { uploadUrl, publicUrl } = json;

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", uploadUrl);
    // Должен совпадать с типом, зашитым в подпись (см. S3_AUDIO_CONTENT_TYPE на сервере).
    xhr.setRequestHeader("Content-Type", "audio/wav");
    xhr.upload.onprogress = (e) => {
      if (!e.lengthComputable || e.total <= 0) return;
      onProgress?.(Math.min(99, Math.max(0, Math.round((e.loaded / e.total) * 100))));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolve();
      } else if (xhr.status === 413) {
        reject(new Error("Файл слишком большой для хранилища. Сожми WAV или выбери файл поменьше."));
      } else {
        reject(new Error(`Хранилище отклонило файл (код ${xhr.status}). Попробуй ещё раз.`));
      }
    };
    xhr.onerror = () =>
      reject(new Error("Загрузка прервалась: проверь интернет и попробуй ещё раз."));
    xhr.onabort = () => reject(new Error("Загрузка отменена."));
    xhr.send(file);
  });

  return publicUrl;
}

/**
 * Загружает WAV трека и возвращает его публичный URL (Vercel Blob, S3 или Supabase Storage).
 */
export async function uploadReleaseTrackFileClient(
  objectPath: string,
  file: File,
  options?: {
    onProgress?: (percent: number) => void;
    releaseId?: string;
    trackIndex?: number;
  }
): Promise<string> {
  if (typeof window === "undefined") {
    throw new Error("Загрузка трека доступна только в браузере.");
  }

  const external = getExternalAudioStorage();
  if (external && options?.releaseId != null && options.trackIndex != null) {
    if (external === "blob") {
      return uploadReleaseTrackFileToVercelBlob(
        objectPath,
        options.releaseId,
        options.trackIndex,
        file,
        options.onProgress
      );
    }
    return uploadReleaseTrackFileToS3(options.releaseId, options.trackIndex, file, options.onProgress);
  }

  if (options?.releaseId == null || options.trackIndex == null) {
    throw new Error("Загрузка трека: не указан релиз или номер трека.");
  }
  return uploadReleaseTrackFileViaTus(options.releaseId, options.trackIndex, file, options.onProgress);
}
