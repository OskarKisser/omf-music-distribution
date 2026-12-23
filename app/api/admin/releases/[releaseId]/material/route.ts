import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAdminSupabaseClient } from "@/lib/admin-release-api-guard";
import { getTelegramAuthContextFromRequest } from "@/lib/api/with-telegram-auth";
import { buildMaterialNotes } from "@/lib/material-check";
import { checkReleaseAudio } from "@/lib/server/material-check";
import type { ReleaseRecord, ReleaseTrackRow } from "@/repositories/releases/types";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const paramsSchema = z.object({ releaseId: z.string().uuid() });

/** Замечания к материалу релиза: звук, дубли файлов, отрывок TikTok, тексты. */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ releaseId: string }> }
): Promise<Response> {
  const guard = await requireAdminSupabaseClient(request, getTelegramAuthContextFromRequest(request));
  if (!guard.ok) return guard.response;

  const parsed = paramsSchema.safeParse(await context.params);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Некорректный ID релиза." }, { status: 400 });
  }
  const { releaseId } = parsed.data;

  const [rel, tr] = await Promise.all([
    guard.supabase
      .from("releases")
      .select("id, lyrics, performance_language, tiktok_start_sec")
      .eq("id", releaseId)
      .maybeSingle(),
    guard.supabase
      .from("tracks")
      .select("release_id, index, title, explicit, file_path, lyrics, credits")
      .eq("release_id", releaseId)
      .order("index", { ascending: true })
  ]);
  if (rel.error || tr.error) {
    console.error("[admin/material] load:", rel.error?.message ?? tr.error?.message);
    return NextResponse.json({ ok: false, error: "Не удалось загрузить релиз." }, { status: 500 });
  }
  if (!rel.data) return NextResponse.json({ ok: false, error: "Релиз не найден." }, { status: 404 });

  const tracks = (tr.data ?? []) as ReleaseTrackRow[];
  const checks = await checkReleaseAudio(guard.supabase, releaseId, tracks);
  return NextResponse.json({ ok: true, notes: buildMaterialNotes(rel.data as ReleaseRecord, tracks, checks) });
}
