import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { promoResultsComplete, type PromoOrderRow, type PromoResultVariant, type PromoSnippetRow } from "@/lib/promo/order";
import { deliverPromoResults } from "@/lib/promo/notify.server";
import { parsePromoOrderId, requirePromoAdmin } from "@/lib/promo/admin-guard.server";
import { PROMO_ORDER_SELECT } from "@/lib/promo/owner.server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

type Params = { params: Promise<{ orderId: string }> };

/** «Готов»: все ролики загружены → статус, бот присылает клиенту лёгкие версии. */
export async function POST(request: NextRequest, { params }: Params): Promise<Response> {
  const guard = await requirePromoAdmin(request);
  if (!guard.ok) return guard.response;
  const id = parsePromoOrderId((await params).orderId);
  if (!id) return NextResponse.json({ ok: false, error: "Некорректный номер заказа." }, { status: 400 });

  const [orderRes, snippetsRes, resultsRes] = await Promise.all([
    guard.supabase.from("promo_orders").select(PROMO_ORDER_SELECT).eq("id", id).maybeSingle(),
    guard.supabase.from("promo_snippets").select("idx, start_sec, end_sec").eq("order_id", id).order("idx"),
    guard.supabase.from("promo_results").select("snippet_idx, variant, url").eq("order_id", id)
  ]);
  if (orderRes.error || snippetsRes.error || resultsRes.error) {
    return NextResponse.json({ ok: false, error: "Не удалось загрузить заказ." }, { status: 500 });
  }
  if (!orderRes.data) return NextResponse.json({ ok: false, error: "Заказ не найден." }, { status: 404 });
  const order = orderRes.data as unknown as PromoOrderRow;
  const snippets = (snippetsRes.data ?? []) as PromoSnippetRow[];
  const results = (resultsRes.data ?? []) as Array<{ snippet_idx: number; variant: PromoResultVariant; url: string }>;

  if (order.status !== "in_progress") {
    return NextResponse.json({ ok: false, error: "Готовым можно отметить только заказ в работе." }, { status: 409 });
  }
  if (!promoResultsComplete(snippets, results)) {
    return NextResponse.json(
      { ok: false, error: "Загрузите полную и лёгкую версию для каждого отрезка." },
      { status: 400 }
    );
  }

  const now = new Date().toISOString();
  const { data: updated, error } = await guard.supabase
    .from("promo_orders")
    .update({ status: "ready", ready_at: now, updated_at: now })
    .eq("id", id)
    .eq("status", "in_progress")
    .select(PROMO_ORDER_SELECT)
    .maybeSingle();
  if (error) {
    console.error("[admin/promo/ready] update:", error.message);
    return NextResponse.json({ ok: false, error: "Не удалось сменить статус." }, { status: 500 });
  }
  if (!updated) return NextResponse.json({ ok: false, error: "Статус уже изменился, обновите страницу." }, { status: 409 });

  const light = new Map(results.filter((r) => r.variant === "light").map((r) => [r.snippet_idx, r.url]));
  const { sentIdx, notified } = await deliverPromoResults(order, snippets, light, request.nextUrl.origin);
  if (sentIdx.length) {
    await guard.supabase
      .from("promo_results")
      .update({ sent_at: new Date().toISOString() })
      .eq("order_id", id)
      .eq("variant", "light")
      .in("snippet_idx", sentIdx);
  }
  return NextResponse.json({ ok: true, order: updated, sent: sentIdx.length, total: snippets.length, notified });
}
