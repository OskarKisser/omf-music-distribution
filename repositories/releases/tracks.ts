import { releaseApiRequest } from "../../lib/api/release-client";
import type { TrackCredits } from "../../lib/track-credits";
import { sanitizeTrackFilename } from "../../lib/track-filename";

/**
 * Upsert трека (`release_id, index`) через `/api/releases/tracks`.
 * Владелец строки (`user_id` / `telegram_id` / `user_uuid`) копируется сервером из релиза.
 */
export async function addReleaseTrack(params: {
  releaseId: string;
  index: number;
  title: string;
  explicit: boolean;
  /** Адрес файла после загрузки — в БД пишется в колонку `file_path`. */
  audioUrl: string;
  /** Текст песни; пустая строка → null в БД. */
  lyrics?: string | null;
  /** Гости именно этого трека; пустой список — точно без гостей. */
  featuringArtists?: string[];
  /** ФИО, бит и отрывок этого трека; {} — всё как в паспорте. */
  credits?: TrackCredits;
  /** `File.name` загруженного WAV; без файла не передаётся. */
  originalFilename?: string;
}): Promise<void> {
  const { lyrics, originalFilename, featuringArtists, ...rest } = params;
  const body = {
    ...rest,
    title: rest.title.trim(),
    lyrics: lyrics == null || String(lyrics).trim() === "" ? null : String(lyrics).trim(),
    originalFilename: sanitizeTrackFilename(originalFilename),
    featuringArtists: featuringArtists?.map((n) => n.trim()).filter(Boolean)
  };
  await releaseApiRequest("/api/releases/tracks", { method: "POST", body });
}

/** Удалить строки треков с номером `fromIndex` и дальше: остались от треков, которые артист убрал. */
export async function trimReleaseTracks(releaseId: string, fromIndex: number): Promise<void> {
  await releaseApiRequest("/api/releases/tracks", { method: "DELETE", body: { releaseId, fromIndex } });
}
