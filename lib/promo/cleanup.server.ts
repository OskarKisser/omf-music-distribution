import type { SupabaseClient } from "@supabase/supabase-js";
import { del } from "@vercel/blob";
import { isPromoBlobUrl } from "@/lib/promo/blob-url";
import { PROMO_KEEP_FILES_DAYS } from "@/lib/promo/order";

const BATCH = 50;

/**
 * Удаляет файлы заказов (обложка, трек, готовые ролики) через 30 дней после «Готов» или «Отменён».
 * Заказ и его параметры остаются, у заказа ставится files_purged_at.
 */
export async function purgeOldPromoFiles(
  admin: SupabaseClient,
  now: Date = new Date()
): Promise<{ purged: number; failed: number }> {
  const cutoff = new Date(now.getTime() - PROMO_KEEP_FILES_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await admin
    .from("promo_orders")
    .select("id, cover_url, track_url, promo_results(url)")
    .is("files_purged_at", null)
    .or(`and(status.eq.ready,ready_at.lt.${cutoff}),and(status.eq.cancelled,cancelled_at.lt.${cutoff})`)
    .limit(BATCH);
  if (error) throw new Error(`promo purge: ${error.message}`);

  let purged = 0;
  let failed = 0;
  for (const row of (data ?? []) as Array<{
    id: number;
    cover_url: string | null;
    track_url: string | null;
    promo_results?: Array<{ url: string }>;
  }>) {
    const urls = [row.cover_url, row.track_url, ...(row.promo_results ?? []).map((r) => r.url)].filter(
      (u): u is string => typeof u === "string" && isPromoBlobUrl(u)
    );
    try {
      if (urls.length) await del(urls);
      const stamp = new Date().toISOString();
      const [upd, res] = await Promise.all([
        admin
          .from("promo_orders")
          .update({ cover_url: null, track_url: null, files_purged_at: stamp, updated_at: stamp })
          .eq("id", row.id),
        admin.from("promo_results").delete().eq("order_id", row.id)
      ]);
      if (upd.error || res.error) throw new Error(upd.error?.message ?? res.error?.message);
      purged += 1;
    } catch (e) {
      failed += 1;
      console.error(`[promo purge] order ${row.id}:`, e instanceof Error ? e.message : e);
    }
  }
  return { purged, failed };
}
