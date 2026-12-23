import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { requireAdminSupabaseClient } from "@/lib/admin-release-api-guard";
import { getTelegramAuthContextFromRequest } from "@/lib/api/with-telegram-auth";
import type { AdminStatsResponse, AdminStuckRelease } from "@/types/admin";

/** Через сколько минут после создания незавершённый релиз считается застрявшим. */
const STUCK_AFTER_MIN = 30;

function stuckDupKey(telegramId: unknown, title: string | null | undefined): string {
  return `${String(telegramId ?? "").trim()}|${(title ?? "").trim().toLowerCase()}`;
}

/** Начатые, но не отправленные релизы за 30 дней — единственное, что показывает экран очереди. */
async function handleAdminStats(request: NextRequest): Promise<Response> {
  const guard = await requireAdminSupabaseClient(
    request,
    getTelegramAuthContextFromRequest(request)
  );
  if (!guard.ok) return guard.response;
  const supabase = guard.supabase;

  const since30 = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

  // Застряли до отправки: релиз начат, но финальный submit не нажат — в очередь модерации не попадает.
  const stuck: AdminStuckRelease[] = [];
  try {
    const stuckBefore = new Date(Date.now() - STUCK_AFTER_MIN * 60 * 1000).toISOString();
    const { data: stuckRows } = await supabase
      .from("releases")
      .select("id, title, track_name, artist_name, status, artwork_url, telegram_username, telegram_id, created_at, tracks(count)")
      .in("status", ["draft", "pending"])
      .lte("created_at", stuckBefore)
      .gte("created_at", since30)
      .order("created_at", { ascending: false })
      .limit(20);
    // Брошенный черновик-дубль: тот же артист потом отправил релиз с тем же названием.
    // Такой черновик не «застрял» — напоминать не о чем.
    const stuckTgIds = Array.from(
      new Set((stuckRows ?? []).map((r) => String((r as { telegram_id?: unknown }).telegram_id ?? "").trim()).filter(Boolean))
    );
    const submittedAt = new Map<string, string>();
    if (stuckTgIds.length > 0) {
      const { data: sentRows } = await supabase
        .from("releases")
        .select("telegram_id, title, track_name, created_at")
        .in("telegram_id", stuckTgIds)
        .not("status", "in", "(draft,pending)")
        .gte("created_at", since30)
        .limit(500);
      for (const s of sentRows ?? []) {
        const row = s as { telegram_id: unknown; title: string | null; track_name: string | null; created_at: string };
        const key = stuckDupKey(row.telegram_id, row.title || row.track_name);
        const prev = submittedAt.get(key);
        if (!prev || row.created_at > prev) submittedAt.set(key, row.created_at);
      }
    }
    for (const r of stuckRows ?? []) {
      const dup = r as { telegram_id?: unknown; title?: string | null; track_name?: string | null; created_at: string };
      const sentAt = submittedAt.get(stuckDupKey(dup.telegram_id, dup.title || dup.track_name));
      if (sentAt && new Date(sentAt).getTime() >= new Date(dup.created_at).getTime()) continue;
      const row = r as {
        id: string;
        title: string | null;
        track_name: string | null;
        artist_name: string | null;
        status: "draft" | "pending";
        artwork_url: string | null;
        telegram_username: string | null;
        telegram_id: string | number | null;
        created_at: string;
        tracks: { count: number }[] | null;
      };
      stuck.push({
        id: row.id,
        title: row.title?.trim() || row.track_name?.trim() || "Без названия",
        artist_name: row.artist_name?.trim() || "—",
        status: row.status,
        artwork_url: row.artwork_url,
        telegram_username: row.telegram_username,
        can_remind: /^\d+$/.test(String(row.telegram_id ?? "").trim()),
        created_at: row.created_at,
        tracks_count: row.tracks?.[0]?.count ?? 0
      });
    }
  } catch (e) {
    console.error("[admin/stats] stuck:", e instanceof Error ? e.message : e);
  }

  const body: AdminStatsResponse = { ok: true, stuck };
  return NextResponse.json(body);
}

export const GET = handleAdminStats;
