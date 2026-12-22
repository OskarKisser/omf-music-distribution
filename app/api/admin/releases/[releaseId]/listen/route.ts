import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAdminSupabaseClient } from "@/lib/admin-release-api-guard";
import { getTelegramAuthContextFromRequest } from "@/lib/api/with-telegram-auth";
import { readableAudioUrl } from "@/lib/server/private-audio";
import { isAllowedStorageUrl } from "@/lib/storage-url-allowlist";

export const dynamic = "force-dynamic";

const inputSchema = z.object({
  releaseId: z.string().uuid(),
  trackIndex: z.coerce.number().int().min(0).max(99)
});

/** Прослушивание трека в админке: перенаправляет на временную ссылку приватного хранилища. */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ releaseId: string }> }
): Promise<Response> {
  const guard = await requireAdminSupabaseClient(request, getTelegramAuthContextFromRequest(request));
  if (!guard.ok) return guard.response;

  const parsed = inputSchema.safeParse({
    releaseId: (await context.params).releaseId,
    trackIndex: request.nextUrl.searchParams.get("trackIndex") ?? undefined
  });
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Некорректный запрос." }, { status: 400 });
  }

  const { data, error } = await guard.supabase
    .from("tracks")
    .select("file_path")
    .eq("release_id", parsed.data.releaseId)
    .eq("index", parsed.data.trackIndex)
    .maybeSingle();
  if (error) {
    console.error("[admin/listen] track:", error.message);
    return NextResponse.json({ ok: false, error: "Не удалось загрузить трек." }, { status: 500 });
  }
  const url = (data?.file_path as string | null | undefined)?.trim();
  if (!url || !isAllowedStorageUrl(url)) {
    return NextResponse.json({ ok: false, error: "Аудиофайл не найден." }, { status: 404 });
  }

  try {
    const res = NextResponse.redirect(await readableAudioUrl(url), 302);
    res.headers.set("Cache-Control", "no-store");
    return res;
  } catch (e) {
    console.error("[admin/listen] sign:", e instanceof Error ? e.message : e);
    return NextResponse.json({ ok: false, error: "Не удалось открыть файл." }, { status: 502 });
  }
}
