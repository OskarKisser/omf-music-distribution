import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAdminSupabaseClient } from "@/lib/admin-release-api-guard";
import type { AdminReleaseRow } from "@/lib/admin-release-metadata";
import { getTelegramAuthContextFromRequest } from "@/lib/api/with-telegram-auth";
import {
  CABINET_URL,
  CabinetError,
  cabinetCredentials,
  findCabinetRelease,
  openCabinet
} from "@/lib/server/taf-cabinet";
import { downloadStorageObjectBytes, guessFilenameFromUrl } from "@/lib/supabase-storage-download";
import { buildCabinetPayload, sortTracks } from "@/lib/taf-cabinet-payload";
import { buildTrackAudioFilename } from "@/lib/track-filename";
import { ensureWavBitDepthForDelivery } from "@/lib/wav-bit-depth";
import type { ReleaseTrackRow } from "@/repositories/releases/types";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** После этого новый файл не начинаем: админка повторит запрос и продолжит с того же места. */
const START_FILE_BUDGET_MS = 90_000;

const paramsSchema = z.object({ releaseId: z.string().uuid() });

const fail = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status });

/**
 * Черновик релиза в кабинете TAF: поля, обложка, WAV. В дистрибуцию НЕ отправляет — это делает админ в кабинете.
 * Повторный вызов догружает недостающие файлы и не трогает то, что уже поправили руками.
 */
export async function POST(
  request: NextRequest,
  routeContext: { params: Promise<{ releaseId: string }> }
): Promise<Response> {
  const startedAt = Date.now();
  const guard = await requireAdminSupabaseClient(request, getTelegramAuthContextFromRequest(request));
  if (!guard.ok) return guard.response;

  const parsed = paramsSchema.safeParse(await routeContext.params);
  if (!parsed.success) return fail("Некорректный ID релиза.", 400);
  const { releaseId } = parsed.data;

  const credentials = cabinetCredentials();
  if (!credentials) {
    return fail("Кабинет не подключён: задайте TAF_CABINET_EMAIL и TAF_CABINET_PASSWORD.", 503);
  }

  const [releaseRes, tracksRes] = await Promise.all([
    guard.supabase.from("releases").select("*").eq("id", releaseId).maybeSingle(),
    guard.supabase.from("tracks").select("*").eq("release_id", releaseId).order("index", { ascending: true })
  ]);
  if (releaseRes.error || tracksRes.error) {
    console.error("[admin/send-cabinet] load:", releaseRes.error?.message ?? tracksRes.error?.message);
    return fail("Не удалось загрузить релиз.", 500);
  }
  if (!releaseRes.data) return fail("Релиз не найден.", 404);

  const release = releaseRes.data as AdminReleaseRow;
  if (release.status !== "ready") return fail("Сначала прими релиз, потом отправляй в кабинет.", 409);
  const tracks = sortTracks((tracksRes.data ?? []) as ReleaseTrackRow[]);
  const artworkUrl = typeof release.artwork_url === "string" ? release.artwork_url.trim() : "";
  if (tracks.length === 0) return fail("В релизе нет треков.", 409);
  if (!artworkUrl) return fail("В релизе нет обложки.", 409);
  const noAudio = tracks.find((t) => !t.file_path?.trim());
  if (noAudio) return fail(`Нет WAV у трека «${noAudio.title}».`, 409);

  try {
    const { payload, warnings } = buildCabinetPayload(release, tracks);
    const cabinet = await openCabinet(credentials);
    const found = findCabinetRelease(await cabinet.list(), releaseId, payload);
    if (found.lookalike) return fail("Такой релиз уже есть в кабинете — второй не создаю.", 409);

    const draft = found.own ?? (await cabinet.createDraft(payload));
    const reply = (done: boolean, uploaded: number, total: number) =>
      NextResponse.json({ ok: true, done, uploaded, total, warnings, url: CABINET_URL });

    const total = tracks.length + 1;
    if (draft.status !== "draft" && draft.status !== "rejected") return reply(true, total, total);

    const cabinetTracks = [...(draft.tracks ?? [])].sort((a, b) => a.position - b.position);
    if (cabinetTracks.length !== tracks.length) {
      return fail("В черновике кабинета другое число треков — проверь его вручную.", 409);
    }

    const jobs: (() => Promise<unknown>)[] = [];
    if (!draft.has_cover) {
      jobs.push(async () => {
        const { data, contentType } = await downloadStorageObjectBytes(guard.supabase, artworkUrl);
        const file = new Blob([data], { type: contentType ?? "image/jpeg" });
        await cabinet.uploadCover(draft.id, file, guessFilenameFromUrl(artworkUrl, "cover.jpg"));
      });
    }
    tracks.forEach((t, i) => {
      if (cabinetTracks[i].has_audio) return;
      jobs.push(async () => {
        const { data } = await downloadStorageObjectBytes(guard.supabase, t.file_path ?? "");
        const file = new Blob([ensureWavBitDepthForDelivery(data)], { type: "audio/wav" });
        const name = buildTrackAudioFilename({ title: t.title, fallback: `track-${i + 1}.wav` });
        await cabinet.uploadAudio(draft.id, cabinetTracks[i].id, file, name);
      });
    });

    let uploaded = total - jobs.length;
    for (const [i, job] of jobs.entries()) {
      if (i > 0 && Date.now() - startedAt > START_FILE_BUDGET_MS) return reply(false, uploaded, total);
      await job();
      uploaded += 1;
    }
    return reply(true, total, total);
  } catch (e: unknown) {
    console.error("[admin/send-cabinet]", e instanceof Error ? e.message : "failed");
    return fail(e instanceof CabinetError ? e.message : "Не удалось передать файлы в кабинет.", 502);
  }
}
