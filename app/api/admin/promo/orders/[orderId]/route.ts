import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { buildPromoOrderJson, type PromoOrderRow, type PromoSnippetRow } from "@/lib/promo/order";
import { parsePromoOrderId, requirePromoAdmin } from "@/lib/promo/admin-guard.server";
import { PROMO_ORDER_SELECT } from "@/lib/promo/owner.server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Params = { params: Promise<{ orderId: string }> };

/** Карточка заказа для админа: параметры, отрезки, готовые ролики и order.json. */
export async function GET(request: NextRequest, { params }: Params): Promise<Response> {
  const guard = await requirePromoAdmin(request);
  if (!guard.ok) return guard.response;
  const id = parsePromoOrderId((await params).orderId);
  if (!id) return NextResponse.json({ ok: false, error: "Некорректный номер заказа." }, { status: 400 });

  const [orderRes, snippetsRes, resultsRes] = await Promise.all([
    guard.supabase.from("promo_orders").select(PROMO_ORDER_SELECT).eq("id", id).maybeSingle(),
    guard.supabase.from("promo_snippets").select("idx, start_sec, end_sec").eq("order_id", id).order("idx"),
    guard.supabase.from("promo_results").select("snippet_idx, variant, url, bytes, uploaded_at, sent_at").eq("order_id", id)
  ]);
  if (orderRes.error) {
    console.error("[admin/promo/order] load:", orderRes.error.message);
    return NextResponse.json({ ok: false, error: "Не удалось загрузить заказ." }, { status: 500 });
  }
  if (!orderRes.data) return NextResponse.json({ ok: false, error: "Заказ не найден." }, { status: 404 });

  const order = orderRes.data as unknown as PromoOrderRow;
  const snippets = (snippetsRes.data ?? []) as PromoSnippetRow[];
  return NextResponse.json({
    ok: true,
    order,
    snippets,
    results: resultsRes.data ?? [],
    orderJson: buildPromoOrderJson(order, snippets)
  });
}
