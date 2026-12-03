import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { PROMO_STATUSES, type PromoStatus } from "@/lib/promo/order";
import { requirePromoAdmin } from "@/lib/promo/admin-guard.server";
import { PROMO_ORDER_SELECT } from "@/lib/promo/owner.server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Заказы промо для админа. `?status=` — фильтр; без него — все оформленные (без черновиков). */
export async function GET(request: NextRequest): Promise<Response> {
  const guard = await requirePromoAdmin(request);
  if (!guard.ok) return guard.response;

  const raw = request.nextUrl.searchParams.get("status");
  const status = PROMO_STATUSES.includes(raw as PromoStatus) ? (raw as PromoStatus) : null;

  let q = guard.supabase
    .from("promo_orders")
    .select(`${PROMO_ORDER_SELECT}, promo_snippets(idx, start_sec, end_sec)`)
    .order("submitted_at", { ascending: false, nullsFirst: false })
    .limit(200);
  q = status ? q.eq("status", status) : q.neq("status", "draft");
  const { data, error } = await q;
  if (error) {
    console.error("[admin/promo/orders] list:", error.message);
    return NextResponse.json({ ok: false, error: "Не удалось загрузить заказы." }, { status: 500 });
  }

  // Счётчики для фильтра — по всем оформленным заказам.
  const { data: all } = await guard.supabase.from("promo_orders").select("status").neq("status", "draft");
  const counts: Partial<Record<PromoStatus, number>> = {};
  for (const r of (all ?? []) as Array<{ status: PromoStatus }>) counts[r.status] = (counts[r.status] ?? 0) + 1;

  return NextResponse.json({ ok: true, orders: data ?? [], counts });
}
