import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { promoOrderProblems, type PromoSnippetRow } from "@/lib/promo/order";
import { notifyAdminNewPromoOrder } from "@/lib/promo/notify.server";
import { PROMO_ORDER_SELECT, loadOwnedPromoOrder, requirePromoActor } from "@/lib/promo/owner.server";
import { loadPromoSettings } from "@/lib/promo/settings.server";
import { rejectIfTooMany } from "@/lib/api/actor-rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Params = { params: Promise<{ orderId: string }> };

/**
 * «Оформить»: проверяет заказ целиком, фиксирует цену и переводит в «Ожидает оплаты».
 * Оплата — только лично в чате с менеджером; бот пишет админу о новом заказе.
 */
export async function POST(request: NextRequest, { params }: Params): Promise<Response> {
  const ctx = await requirePromoActor(request);
  if (!ctx.ok) return ctx.response;
  const limited = await rejectIfTooMany(ctx.actor, "promo-order");
  if (limited) return limited;
  const loaded = await loadOwnedPromoOrder(ctx, (await params).orderId);
  if (!loaded.ok) return loaded.response;
  const order = loaded.order;
  if (order.status !== "draft") {
    return NextResponse.json({ ok: true, order, already: true });
  }

  const settings = await loadPromoSettings(ctx.admin);
  if (!settings.is_enabled) {
    return NextResponse.json({ ok: false, error: "Заказ промо сейчас недоступен." }, { status: 409 });
  }

  const { data: snippetData, error: snErr } = await ctx.admin
    .from("promo_snippets")
    .select("idx, start_sec, end_sec")
    .eq("order_id", order.id)
    .order("idx", { ascending: true });
  if (snErr) {
    console.error("[promo/submit] snippets:", snErr.message);
    return NextResponse.json({ ok: false, error: "Не удалось оформить заказ." }, { status: 500 });
  }
  const snippets = (snippetData ?? []) as PromoSnippetRow[];

  const problems = promoOrderProblems(order, snippets);
  if (problems.length) {
    return NextResponse.json({ ok: false, error: problems[0], problems }, { status: 400 });
  }

  // Цена и статус — в одной транзакции в базе: отрезки там же пересчитываются под блокировкой заказа,
  // поэтому параллельное сохранение отрезков не изменит заказ между подсчётом цены и оформлением.
  const { data: rows, error } = await ctx.admin.rpc("promo_submit_order", {
    p_order_id: order.id,
    p_price_rub: settings.price_rub,
    p_price_mode: settings.price_mode
  });
  if (error) {
    console.error("[promo/submit] rpc:", error.message);
    return NextResponse.json({ ok: false, error: "Не удалось оформить заказ." }, { status: 500 });
  }
  const updated = Array.isArray(rows) ? rows[0] : rows;
  // Заказ уже оформил параллельный запрос (или отрезки исчезли): второе уведомление не шлём.
  if (!updated) {
    const { data: fresh } = await ctx.admin.from("promo_orders").select(PROMO_ORDER_SELECT).eq("id", order.id).maybeSingle();
    if ((fresh as { status?: string } | null)?.status === "draft") {
      return NextResponse.json({ ok: false, error: "Добавьте от 1 до 3 отрезков." }, { status: 400 });
    }
    return NextResponse.json({ ok: true, order: fresh ?? order, already: true });
  }

  // Отрезки — те, что в базе на момент оформления.
  const { data: finalSnippets } = await ctx.admin
    .from("promo_snippets")
    .select("idx, start_sec, end_sec")
    .eq("order_id", order.id)
    .order("idx", { ascending: true });

  await notifyAdminNewPromoOrder(
    updated as typeof order,
    (finalSnippets ?? snippets) as PromoSnippetRow[],
    request.nextUrl.origin
  );
  return NextResponse.json({ ok: true, order: updated, managerUsername: settings.manager_username });
}
