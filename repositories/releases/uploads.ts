import {
  cleanupReleaseStorage,
  requestStorageUploadTicket,
  uploadToSignedStorageUrl
} from "../../lib/storage-upload-client";
import { uploadReleaseTrackFileClient } from "../../lib/storage-track-upload-client";
import { getReleaseTrackAudioPath } from "../../lib/storagePaths";
import { markReleaseFailed } from "./queries";
import { ALLOWED_AUDIO_MIME, ALLOWED_ARTWORK_MIME, RELEASE_FILE_LIMITS } from "./types";
import type { UploadAssetOptions } from "./types";

function humanizeUploadError(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

async function handleUploadFailure(
  releaseId: string | undefined,
  err: unknown,
  context: string
): Promise<void> {
  if (!releaseId) return;
  const message = `${context}: ${humanizeUploadError(err, "неизвестная ошибка")}`;
  try {
    await markReleaseFailed(releaseId, message);
  } catch {
    /* уже отдали ошибку выше */
  }
}

function validateAudioFileStrict(file: File, maxSizeMb: number): void {
  const sizeMb = file.size / (1024 * 1024);
  if (sizeMb > maxSizeMb) {
    throw new Error(`Аудио слишком большое. Максимум ${maxSizeMb} МБ.`);
  }
  const name = file.name.toLowerCase();
  const hasWavExt = name.endsWith(".wav");
  const mime = file.type.trim().toLowerCase();

  if (ALLOWED_AUDIO_MIME.has(mime)) return;
  if (mime.length === 0 && hasWavExt) return;
  if (mime === "application/octet-stream" && hasWavExt) return;

  throw new Error(
    "Допустим только WAV: MIME audio/wav / audio/x-wav или файл с расширением .wav."
  );
}

function artworkLooksLikePngOrJpeg(file: File): boolean {
  const mime = file.type.trim().toLowerCase();
  const name = file.name.toLowerCase();
  const png =
    mime === "image/png" || name.endsWith(".png");
  const jpeg =
    mime === "image/jpeg" ||
    mime === "image/jpg" ||
    name.endsWith(".jpg") ||
    name.endsWith(".jpeg");
  if (png || jpeg) return true;
  if (mime === "" || mime === "application/octet-stream") {
    return name.endsWith(".png") || name.endsWith(".jpg") || name.endsWith(".jpeg");
  }
  return ALLOWED_ARTWORK_MIME.has(mime);
}

function artworkExtFromFile(file: File): "png" | "jpg" {
  const mime = file.type.trim().toLowerCase();
  if (mime === "image/png") return "png";
  if (file.name.toLowerCase().endsWith(".png")) return "png";
  return "jpg";
}

function validateArtworkFileStrict(file: File, maxSizeMb: number): void {
  const sizeMb = file.size / (1024 * 1024);
  if (sizeMb > maxSizeMb) {
    throw new Error(`Обложка слишком большая. Максимум ${maxSizeMb} МБ.`);
  }
  if (!artworkLooksLikePngOrJpeg(file)) {
    throw new Error("Обложка: допустимы только JPEG или PNG.");
  }
}

export async function uploadReleaseArtwork(params: {
  userId: number;
  releaseId: string;
  file: File;
  options?: UploadAssetOptions;
}): Promise<string> {
  validateArtworkFileStrict(params.file, RELEASE_FILE_LIMITS.artworkMaxMb);

  const ext = artworkExtFromFile(params.file);
  const mime = ext === "png" ? "image/png" : "image/jpeg";

  try {
    // Права на запись и удаление старой обложки — на сервере (проверка владельца), сюда приходит подписанная ссылка.
    const ticket = await requestStorageUploadTicket(params.releaseId, { kind: "artwork", mime, size: params.file.size });
    await uploadToSignedStorageUrl({
      signedUrl: ticket.signedUrl,
      file: params.file,
      contentType: mime,
      onProgress: params.options?.onProgress
    });
    return ticket.publicUrl;
  } catch (err) {
    if (params.options?.markReleaseFailedOnError?.releaseId) {
      await handleUploadFailure(
        params.options.markReleaseFailedOnError.releaseId,
        err,
        "Ошибка загрузки обложки"
      );
    }
    const wrapped = err instanceof Error ? err : new Error(String(err));
    throw new Error(`Ошибка загрузки обложки: ${wrapped.message}`);
  }
}

export async function uploadReleaseTrackAudio(params: {
  userId: number;
  releaseId: string;
  trackIndex: number;
  file: File;
  options?: UploadAssetOptions;
}): Promise<string> {
  validateAudioFileStrict(params.file, RELEASE_FILE_LIMITS.audioMaxMb);
  const path = getReleaseTrackAudioPath(params.userId, params.releaseId, params.trackIndex);

  try {
    return await uploadReleaseTrackFileClient(path, params.file, {
      onProgress: params.options?.onProgress,
      releaseId: params.releaseId,
      trackIndex: params.trackIndex
    });
  } catch (err) {
    if (params.options?.markReleaseFailedOnError?.releaseId) {
      await handleUploadFailure(
        params.options.markReleaseFailedOnError.releaseId,
        err,
        `Ошибка загрузки WAV трека #${params.trackIndex + 1}`
      );
    }
    throw err;
  }
}

/** Файлы прерванной отправки удаляет сервер: у клиента больше нет права на DELETE в Storage. */
export async function deleteReleaseFiles(params: {
  userId: number;
  releaseId: string;
  trackCount?: number;
}): Promise<void> {
  await cleanupReleaseStorage(params.releaseId, params.trackCount ?? 0);
}
