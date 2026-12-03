import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { promoOrderPrice, promoOrderProblems, type PromoSnippetRow } from "@/lib/promo/order";
import { notifyAdminNewPromoOrder } from "@/lib/promo/notify.server";
import { PROMO_ORDER_SELECT, loadOwnedPromoOrder, requirePromoActor } from "@/lib/promo/owner.server";
import { loadPromoSettings } from "@/lib/promo/settings.server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Params = { params: { orderId: string } };

/**
 * «Оформить»: проверяет заказ целиком, фиксирует цену и переводит в «Ожидает оплаты».
 * Оплата — только лично в чате с менеджером; бот пишет админу о новом заказе.
 */
export async function POST(request: NextRequest, { params }: Params): Promise<Response> {
  const ctx = await requirePromoActor(request);
  if (!ctx.ok) return ctx.response;
  const loaded = await loadOwnedPromoOrder(ctx, params.orderId);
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

  const now = new Date().toISOString();
  const { data: updated, error } = await ctx.admin
    .from("promo_orders")
    .update({
      status: "awaiting_payment",
      submitted_at: now,
      updated_at: now,
      price_rub: promoOrderPrice(settings.price_rub, settings.price_mode, snippets.length),
      price_mode: settings.price_mode
    })
    .eq("id", order.id)
    .eq("status", "draft")
    .select(PROMO_ORDER_SELECT)
    .maybeSingle();
  if (error) {
    console.error("[promo/submit] update:", error.message);
    return NextResponse.json({ ok: false, error: "Не удалось оформить заказ." }, { status: 500 });
  }
  // Двойное нажатие: заказ уже оформил параллельный запрос, второе уведомление не шлём.
  if (!updated) return NextResponse.json({ ok: true, order, already: true });

  await notifyAdminNewPromoOrder(updated as unknown as typeof order, snippets);
  return NextResponse.json({ ok: true, order: updated, managerUsername: settings.manager_username });
}
