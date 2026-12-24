import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createAdminDownloadPath } from "@/lib/admin-download-token";
import { requireAdminSupabaseClient } from "@/lib/admin-release-api-guard";
import { getTelegramAuthContextFromRequest } from "@/lib/api/with-telegram-auth";
import { CabinetError, cabinetCredentials, openCabinetForReading } from "@/lib/server/taf-cabinet";
import { buildTafReleases, type OurRelease } from "@/lib/taf-releases";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Ссылка на обложку одинакова всю неделю, иначе картинка каждый раз грузилась бы заново. */
const COVER_STEP_MS = 7 * 24 * 60 * 60 * 1000;

/** Релизы OMF из кабинета TAF: заявки и вышедшие. Только чтение, у нас ничего не сохраняется. */
export async function GET(request: NextRequest): Promise<Response> {
  const guard = await requireAdminSupabaseClient(request, getTelegramAuthContextFromRequest(request));
  if (!guard.ok) return guard.response;
  const credentials = cabinetCredentials();
  if (!credentials) return NextResponse.json({ ok: false, error: "Кабинет TAF не подключён." }, { status: 503 });

  const readBoth = async (fresh: boolean) => {
    const cabinet = await openCabinetForReading(credentials, fresh);
    return Promise.all([cabinet.list(), cabinet.published()]);
  };
  try {
    const [[requests, published], ours] = await Promise.all([
      // Сессию кабинет мог закрыть раньше срока — тогда входим заново.
      readBoth(false).catch(() => readBoth(true)),
      guard.supabase
        .from("releases")
        .select("id, title, track_name, artist_name, smart_link")
        .in("status", ["ready", "processing"])
        .order("created_at", { ascending: false })
        .limit(1000)
    ]);
    if (ours.error) console.error("[admin/taf-releases] releases:", ours.error.message);

    const step = Math.floor(Date.now() / COVER_STEP_MS) * COVER_STEP_MS;
    const rows = buildTafReleases(requests, published, (ours.data ?? []) as OurRelease[], (kind, id) =>
      createAdminDownloadPath(
        `/api/admin/taf-releases/cover?id=${encodeURIComponent(id)}&kind=${kind}`,
        step,
        (2 * COVER_STEP_MS) / 1000
      )
    );
    return NextResponse.json({ ok: true, rows });
  } catch (e: unknown) {
    console.error("[admin/taf-releases]", e instanceof Error ? e.message : "failed");
    const error = e instanceof CabinetError ? e.message : "Не удалось загрузить релизы из TAF.";
    return NextResponse.json({ ok: false, error }, { status: 502 });
  }
}
