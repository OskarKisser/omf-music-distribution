import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";
import {
  PROMO_LIMITS,
  PROMO_MOODS,
  PROMO_STYLES,
  PROMO_TAG_KINDS,
  isValidTagDate,
  snippetError
} from "@/lib/promo/order";
import { PROMO_ORDER_SELECT, loadOwnedPromoOrder, requirePromoActor } from "@/lib/promo/owner.server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Params = { params: Promise<{ orderId: string }> };

export async function GET(request: NextRequest, { params }: Params): Promise<Response> {
  const ctx = await requirePromoActor(request);
  if (!ctx.ok) return ctx.response;
  const loaded = await loadOwnedPromoOrder(ctx, (await params).orderId);
  if (!loaded.ok) return loaded.response;

  const { data: snippets } = await ctx.admin
    .from("promo_snippets")
    .select("idx, start_sec, end_sec")
    .eq("order_id", loaded.order.id)
    .order("idx", { ascending: true });
  return NextResponse.json({ ok: true, order: loaded.order, snippets: snippets ?? [] });
}

/**
 * Поля формы. Тексты не обрезаем и не нормализуем: в ролик идут ровно как ввёл клиент.
 * Каждое поле необязательно — форма сохраняет шаг за шагом.
 */
const patchSchema = z
  .object({
    style: z.enum(PROMO_STYLES).nullable(),
    mood: z.enum(PROMO_MOODS).nullable(),
    artist: z.string().max(PROMO_LIMITS.maxArtist).nullable(),
    title: z.string().max(PROMO_LIMITS.maxTitle).nullable(),
    tag_kind: z.enum(PROMO_TAG_KINDS).nullable(),
    tag_date: z.string().refine(isValidTagDate, "Дата в формате ДД.ММ.").nullable(),
    artist_below: z.boolean().nullable(),
    comment: z.string().max(PROMO_LIMITS.maxComment),
    snippets: z
      .array(z.object({ startSec: z.number().int().min(0), endSec: z.number().int().min(1) }))
      .max(PROMO_LIMITS.maxSnippets)
  })
  .partial()
  .strict();

export async function PATCH(request: NextRequest, { params }: Params): Promise<Response> {
  const ctx = await requirePromoActor(request);
  if (!ctx.ok) return ctx.response;
  const loaded = await loadOwnedPromoOrder(ctx, (await params).orderId);
  if (!loaded.ok) return loaded.response;
  const order = loaded.order;
  if (order.status !== "draft") {
    return NextResponse.json({ ok: false, error: "Оформленный заказ нельзя изменить." }, { status: 409 });
  }

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = patchSchema.safeParse(json);
  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message ?? "Некорректные данные.";
    return NextResponse.json({ ok: false, error: msg }, { status: 400 });
  }
  const { snippets, ...fields } = parsed.data;

  if (snippets) {
    const duration = order.track_duration_sec == null ? null : Number(order.track_duration_sec);
    for (const [i, s] of snippets.entries()) {
      const err = snippetError(s, duration);
      if (err) return NextResponse.json({ ok: false, error: `Отрезок ${i + 1}: ${err}` }, { status: 400 });
    }
  }

  const patch: Record<string, unknown> = { ...fields, updated_at: new Date().toISOString() };
  // Подпись не «дата» — дату не храним, чтобы она не всплыла в order.json.
  if (fields.tag_kind && fields.tag_kind !== "date") patch.tag_date = null;

  const { data: updated, error } = await ctx.admin
    .from("promo_orders")
    .update(patch)
    .eq("id", order.id)
    .eq("status", "draft")
    .select(PROMO_ORDER_SELECT)
    .maybeSingle();
  if (error || !updated) {
    console.error("[promo/orders] patch:", error?.message);
    return NextResponse.json({ ok: false, error: "Не удалось сохранить заказ." }, { status: 500 });
  }

  if (snippets) {
    const del = await ctx.admin.from("promo_snippets").delete().eq("order_id", order.id);
    if (del.error?.code === "23514") {
      // Заказ оформили параллельно: база не даёт менять отрезки не у черновика.
      return NextResponse.json({ ok: false, error: "Оформленный заказ нельзя изменить." }, { status: 409 });
    }
    if (del.error) {
      console.error("[promo/orders] snippets delete:", del.error.message);
      return NextResponse.json({ ok: false, error: "Не удалось сохранить отрезки." }, { status: 500 });
    }
    if (snippets.length) {
      const ins = await ctx.admin.from("promo_snippets").insert(
        snippets.map((s, idx) => ({ order_id: order.id, idx, start_sec: s.startSec, end_sec: s.endSec }))
      );
      if (ins.error) {
        console.error("[promo/orders] snippets insert:", ins.error.message);
        return NextResponse.json({ ok: false, error: "Не удалось сохранить отрезки." }, { status: 500 });
      }
    }
  }

  return NextResponse.json({ ok: true, order: updated });
}
