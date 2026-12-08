import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { jsonError, loadOwnedRelease, readJsonBody, rejectIfLocked } from "@/lib/api/release-owner-route";
import {
  STORAGE_BUCKET_ARTWORK,
  STORAGE_BUCKET_AUDIO_LEGACY,
  STORAGE_BUCKET_RELEASE_TRACKS
} from "@/lib/storage-buckets";
import { getReleaseArtworkPath, getReleaseAudioPath, getReleaseTrackAudioPath } from "@/lib/storagePaths";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const paramsSchema = z.object({ releaseId: z.string().uuid() });
const bodySchema = z.object({ trackCount: z.number().int().min(0).max(100).default(0) });

/**
 * Убрать файлы прерванной отправки (WAV треков, старое аудио, обложку) — только у своего черновика.
 * Раньше клиент удалял их сам по anon-ключу, для этого Storage разрешал DELETE всем.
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
  const parsed = bodySchema.safeParse(body.value ?? {});
  if (!parsed.success) return jsonError(400, "Некорректный запрос.");

  const owner = Number(row.user_id ?? row.telegram_id);
  if (!Number.isFinite(owner) || owner <= 0) return jsonError(409, "У релиза нет владельца для пути файла.");
  const uid = Math.trunc(owner);

  const trackPaths = Array.from({ length: parsed.data.trackCount }, (_, i) => getReleaseTrackAudioPath(uid, releaseId, i));
  const results = await Promise.all([
    admin.storage.from(STORAGE_BUCKET_AUDIO_LEGACY).remove([getReleaseAudioPath(uid, releaseId), ...trackPaths]),
    trackPaths.length > 0 ? admin.storage.from(STORAGE_BUCKET_RELEASE_TRACKS).remove(trackPaths) : Promise.resolve({ error: null }),
    admin.storage
      .from(STORAGE_BUCKET_ARTWORK)
      .remove([getReleaseArtworkPath(uid, releaseId, "jpg"), getReleaseArtworkPath(uid, releaseId, "png")])
  ]);
  const failed = results.map((r) => r.error?.message).filter((m): m is string => Boolean(m) && !/not found|404/i.test(m!));
  if (failed.length > 0) {
    console.error("[storage-cleanup]:", failed.join("; "));
    return jsonError(500, "Не удалось удалить временные файлы.");
  }
  return NextResponse.json({ ok: true });
}

export const POST = handlePost;
