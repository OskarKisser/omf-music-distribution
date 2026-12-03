import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { promoNextStatus, type PromoOrderRow } from "@/lib/promo/order";
import { notifyClientPromoStatus } from "@/lib/promo/notify.server";
import { parsePromoOrderId, requirePromoAdmin } from "@/lib/promo/admin-guard.server";
import { PROMO_ORDER_SELECT } from "@/lib/promo/owner.server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Params = { params: Promise<{ orderId: string }> };

const bodySchema = z.object({ action: z.enum(["paid", "cancel"]) });

const TIME_COLUMN = { in_progress: "paid_at", cancelled: "cancelled_at" } as const;

/** «Оплачено» и «Отменить». Каждая смена статуса — сообщение клиенту от бота. */
export async function POST(request: NextRequest, { params }: Params): Promise<Response> {
  const guard = await requirePromoAdmin(request);
  if (!guard.ok) return guard.response;
  const id = parsePromoOrderId((await params).orderId);
  if (!id) return NextResponse.json({ ok: false, error: "Некорректный номер заказа." }, { status: 400 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Некорректное действие." }, { status: 400 });

  const { data: current, error: loadErr } = await guard.supabase
    .from("promo_orders")
    .select(PROMO_ORDER_SELECT)
    .eq("id", id)
    .maybeSingle();
  if (loadErr) return NextResponse.json({ ok: false, error: "Не удалось загрузить заказ." }, { status: 500 });
  if (!current) return NextResponse.json({ ok: false, error: "Заказ не найден." }, { status: 404 });
  const order = current as unknown as PromoOrderRow;

  const next = promoNextStatus(order.status, parsed.data.action);
  if (!next || next === "draft" || next === "awaiting_payment" || next === "ready") {
    return NextResponse.json({ ok: false, error: "Из этого статуса так нельзя." }, { status: 409 });
  }

  const now = new Date().toISOString();
  // Условие на прежний статус: два нажатия подряд не отправят клиенту два сообщения.
  const { data: updated, error } = await guard.supabase
    .from("promo_orders")
    .update({ status: next, [TIME_COLUMN[next]]: now, updated_at: now })
    .eq("id", id)
    .eq("status", order.status)
    .select(PROMO_ORDER_SELECT)
    .maybeSingle();
  if (error) {
    console.error("[admin/promo/status] update:", error.message);
    return NextResponse.json({ ok: false, error: "Не удалось сменить статус." }, { status: 500 });
  }
  if (!updated) return NextResponse.json({ ok: false, error: "Статус уже изменился, обновите страницу." }, { status: 409 });

  const notified = await notifyClientPromoStatus(order, next, request.nextUrl.origin);
  return NextResponse.json({ ok: true, order: updated, notified });
}
