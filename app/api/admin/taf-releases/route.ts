import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { requireAdminSupabaseClient } from "@/lib/admin-release-api-guard";
import { getTelegramAuthContextFromRequest } from "@/lib/api/with-telegram-auth";
import { cabinetCredentials } from "@/lib/server/taf-cabinet";
import { readTafSnapshot, syncTafSnapshot, type TafSnapshot } from "@/lib/server/taf-snapshot";
import { buildTafReleases, type OurRelease } from "@/lib/taf-releases";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** GET — сохранённый список сразу; POST — сначала обновить его из кабинета. Артистам не пишет. */
async function handle(request: NextRequest, refresh: boolean): Promise<Response> {
  const guard = await requireAdminSupabaseClient(request, getTelegramAuthContextFromRequest(request));
  if (!guard.ok) return guard.response;
  const credentials = cabinetCredentials();
  if (!credentials) return NextResponse.json({ ok: false, error: "Кабинет TAF не подключён." }, { status: 503 });

  try {
    let snapshot: TafSnapshot | null = await readTafSnapshot();
    let syncError: string | null = null;
    let coversLeft = 0;
    if (refresh) ({ snapshot, error: syncError, coversLeft } = await syncTafSnapshot(credentials, snapshot));

    const ours = await guard.supabase
      .from("releases")
      .select("id, title, track_name, artist_name, smart_link")
      .in("status", ["ready", "processing"])
      .order("created_at", { ascending: false })
      .limit(1000);
    if (ours.error) console.error("[admin/taf-releases] releases:", ours.error.message);

    const covers = snapshot?.covers ?? {};
    const rows = buildTafReleases(
      snapshot?.requests ?? [],
      snapshot?.published ?? [],
      (ours.data ?? []) as OurRelease[],
      (kind, id) => covers[`${kind}-${id}`] || null
    );
    return NextResponse.json({ ok: true, rows, syncedAt: snapshot?.syncedAt ?? null, syncError, coversLeft });
  } catch (e: unknown) {
    console.error("[admin/taf-releases]", e instanceof Error ? e.message : "failed");
    return NextResponse.json({ ok: false, error: "Не удалось загрузить релизы из TAF." }, { status: 502 });
  }
}

export const GET = (request: NextRequest): Promise<Response> => handle(request, false);
export const POST = (request: NextRequest): Promise<Response> => handle(request, true);
