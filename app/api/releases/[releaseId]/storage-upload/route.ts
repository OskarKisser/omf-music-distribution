import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { jsonError, loadOwnedRelease, readJsonBody, rejectIfLocked } from "@/lib/api/release-owner-route";
import { MAX_WAV_MB, STORAGE_BUCKET_ARTWORK, STORAGE_BUCKET_RELEASE_TRACKS } from "@/lib/storage-buckets";
import { getReleaseArtworkPath, getReleaseTrackAudioPath } from "@/lib/storagePaths";
import { RELEASE_FILE_LIMITS } from "@/repositories/releases/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const paramsSchema = z.object({ releaseId: z.string().uuid() });
const bodySchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("artwork"),
    mime: z.enum(["image/jpeg", "image/jpg", "image/png"]),
    size: z.number().int().positive()
  }),
  z.object({
    kind: z.literal("track"),
    trackIndex: z.number().int().min(0).max(99),
    size: z.number().int().positive()
  })
]);

/** Сегмент владельца в путях Storage: тот же `user_id`, что пишет `create-draft` (Telegram id или стабильный числовой id веба). */
function ownerSegment(row: Record<string, unknown>): number | null {
  const n = Number(row.user_id ?? row.telegram_id);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : null;
}

/**
 * Подписанная ссылка на загрузку обложки или WAV трека в Supabase Storage.
 * Раньше браузер писал и удалял файлы сам по anon-ключу — это требовало открытых политик Storage,
 * через которые любой мог стереть чужой файл. Теперь владелец проверяется здесь, старый файл удаляет сервер,
 * а в бакет пускает одноразовый токен на конкретный путь.
 */
async function handlePost(request: NextRequest, ctx: { params: Promise<{ releaseId: string }> }): Promise<Response> {
  const params = paramsSchema.safeParse(await ctx.params);
  if (!params.success) return jsonError(400, "Некорректный ID релиза.");
  const { releaseId } = params.data;

  const owned = await loadOwnedRelease(request, releaseId);
  if (!owned.ok) return owned.response;
  const { admin, row } = owned.value;
  const locked = rejectIfLocked(row);
  if (locked) return locked;

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const parsed = bodySchema.safeParse(body.value);
  if (!parsed.success) return jsonError(400, "Некорректный запрос.");

  const owner = ownerSegment(row);
  if (owner == null) return jsonError(409, "У релиза нет владельца для пути файла.");

  let bucket: string;
  let path: string;
  let stale: string[];
  if (parsed.data.kind === "artwork") {
    if (parsed.data.size > RELEASE_FILE_LIMITS.artworkMaxMb * 1024 * 1024) {
      return jsonError(413, `Обложка больше ${RELEASE_FILE_LIMITS.artworkMaxMb} МБ.`);
    }
    const ext = parsed.data.mime === "image/png" ? "png" : "jpg";
    bucket = STORAGE_BUCKET_ARTWORK;
    path = getReleaseArtworkPath(owner, releaseId, ext);
    stale = [path, getReleaseArtworkPath(owner, releaseId, ext === "png" ? "jpg" : "png")];
  } else {
    if (parsed.data.size > MAX_WAV_MB * 1024 * 1024) {
      return jsonError(413, `Файл больше ${MAX_WAV_MB} МБ. Выбери файл поменьше.`);
    }
    bucket = STORAGE_BUCKET_RELEASE_TRACKS;
    path = getReleaseTrackAudioPath(owner, releaseId, parsed.data.trackIndex);
    stale = [path];
  }

  // Старый файл (и обложку другого формата) убираем заранее: иначе в карточке останется прежняя картинка.
  const { error: removeError } = await admin.storage.from(bucket).remove(stale);
  if (removeError && !/not found|404/i.test(removeError.message)) {
    console.warn("[storage-upload] remove:", removeError.message);
  }

  const { data, error } = await admin.storage.from(bucket).createSignedUploadUrl(path, { upsert: true });
  if (error || !data) {
    console.error("[storage-upload] sign:", error?.message);
    return jsonError(500, "Не удалось подготовить загрузку файла.");
  }
  const publicUrl = admin.storage.from(bucket).getPublicUrl(path).data.publicUrl;
  return NextResponse.json({ ok: true, bucket, path: data.path, token: data.token, signedUrl: data.signedUrl, publicUrl });
}

export const POST = handlePost;
