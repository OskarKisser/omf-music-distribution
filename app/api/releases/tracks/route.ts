import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";
import {
  jsonError,
  loadOwnedRelease,
  readJsonBody,
  rejectIfLocked
} from "@/lib/api/release-owner-route";
import { formatErrorMessage } from "@/lib/errors";
import { sanitizeTrackFilename } from "@/lib/track-filename";
import { parseTrackCredits } from "@/lib/track-credits";
import { isAllowedStorageUrl, isReleaseFileUrl, STORAGE_URL_NOT_ALLOWED } from "@/lib/storage-url-allowlist";

export const runtime = "nodejs";

const upsertSchema = z.object({
  releaseId: z.string().uuid(),
  index: z.number().int().min(0).max(99),
  title: z.string().trim().min(1).max(256),
  explicit: z.boolean(),
  /** Публичный URL после загрузки в Storage — колонка `file_path`. */
  audioUrl: z.string().url().max(2048).refine(isAllowedStorageUrl, STORAGE_URL_NOT_ALLOWED),
  lyrics: z.string().max(32000).nullable().optional(),
  /** Имя файла у клиента. Нет при синхронизации без файла — тогда сохранённое имя не трогаем. */
  originalFilename: z.string().max(1024).nullable().optional(),
  /** Гости трека. Нет у открытой старой версии приложения — тогда сохранённое не трогаем. */
  featuringArtists: z.array(z.string().trim().min(1).max(120)).max(12).optional(),
  /** Отличия трека от паспорта. Нет у старой версии приложения — тогда сохранённое не трогаем. */
  credits: z
    .object({
      author_full_name: z.string().max(200).optional(),
      music_author: z.string().max(200).optional(),
      license_type: z.string().max(40).optional(),
      tiktok_start_sec: z.number().int().min(0).max(36000).optional()
    })
    .optional()
});

const deleteSchema = z.object({
  releaseId: z.string().uuid(),
  /** Удалить треки с этого номера и дальше. */
  fromIndex: z.number().int().min(1).max(100)
});

/** Upsert строки трека (`release_id, index`). Владелец строки = владелец релиза. */
async function handleUpsertTrack(request: NextRequest): Promise<Response> {
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const parsed = upsertSchema.safeParse(body.value);
  if (!parsed.success) {
    return jsonError(400, "Некорректное тело запроса.");
  }
  const input = parsed.data;

  const owned = await loadOwnedRelease(request, input.releaseId);
  if (!owned.ok) return owned.response;
  const { admin, row } = owned.value;
  const locked = rejectIfLocked(row);
  if (locked) return locked;
  if (!isReleaseFileUrl(input.audioUrl, row, input.releaseId)) {
    return jsonError(400, STORAGE_URL_NOT_ALLOWED);
  }

  const lyrics = input.lyrics == null || input.lyrics.trim() === "" ? null : input.lyrics.trim();
  const ownerUserId = Number(row.user_id);
  const originalFilename = sanitizeTrackFilename(input.originalFilename);

  const trackRow = {
    release_id: input.releaseId,
    user_id: Number.isFinite(ownerUserId) && ownerUserId > 0 ? Math.trunc(ownerUserId) : null,
    telegram_id: row.telegram_id == null ? null : String(row.telegram_id),
    user_uuid: typeof row.user_uuid === "string" && row.user_uuid ? row.user_uuid : null,
    index: input.index,
    title: input.title,
    explicit: input.explicit,
    file_path: input.audioUrl,
    lyrics,
    ...(input.featuringArtists ? { featuring_artists: input.featuringArtists } : {}),
    ...(input.credits ? { credits: parseTrackCredits(input.credits) ?? {} } : {})
  };
  const upsertOptions = { onConflict: "release_id,index" };

  let { error } = await admin
    .from("tracks")
    .upsert(
      (originalFilename ? { ...trackRow, original_filename: originalFilename } : trackRow) as typeof trackRow,
      upsertOptions
    );
  // Имя файла необязательно: в базе без миграции original_filename трек всё равно должен сохраниться.
  if (error && originalFilename && error.message.includes("original_filename")) {
    console.warn("[releases/tracks POST] original_filename не сохранён:", error.message);
    ({ error } = await admin.from("tracks").upsert(trackRow, upsertOptions));
  }
  if (error) {
    console.error("[releases/tracks POST] upsert:", error.message);
    return jsonError(500, formatErrorMessage(error, "Не удалось сохранить трек."));
  }

  return NextResponse.json({ ok: true });
}

/** Удалить лишние строки треков: артист убрал треки, а в базе они остались. Файлы и первый трек не трогаем. */
async function handleDeleteTracks(request: NextRequest): Promise<Response> {
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const parsed = deleteSchema.safeParse(body.value);
  if (!parsed.success) {
    return jsonError(400, "Некорректное тело запроса.");
  }

  const owned = await loadOwnedRelease(request, parsed.data.releaseId);
  if (!owned.ok) return owned.response;
  const { admin, row } = owned.value;
  const locked = rejectIfLocked(row);
  if (locked) return locked;

  const { error } = await admin
    .from("tracks")
    .delete()
    .eq("release_id", parsed.data.releaseId)
    .gte("index", parsed.data.fromIndex);
  if (error) {
    console.error("[releases/tracks DELETE]:", error.message);
    return jsonError(500, "Не удалось удалить треки.");
  }

  return NextResponse.json({ ok: true });
}

export const POST = handleUpsertTrack;
export const DELETE = handleDeleteTracks;
