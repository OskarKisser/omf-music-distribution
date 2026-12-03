import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  PROMO_ORDER_SELECT,
  promoOwnerFields,
  promoOwnerFilter,
  requirePromoActor
} from "@/lib/promo/owner.server";
import { loadPromoSettings } from "@/lib/promo/settings.server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** «Мои заказы»: оформленные заказы и текущий черновик формы (если есть). */
export async function GET(request: NextRequest): Promise<Response> {
  const ctx = await requirePromoActor(request);
  if (!ctx.ok) return ctx.response;

  const filter = await promoOwnerFilter(ctx.admin, ctx.actor);
  const { data, error } = await ctx.admin
    .from("promo_orders")
    .select(`${PROMO_ORDER_SELECT}, promo_snippets(idx, start_sec, end_sec), promo_results(snippet_idx, variant, url, bytes)`)
    .or(filter)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) {
    console.error("[promo/orders] list:", error.message);
    return NextResponse.json({ ok: false, error: "Не удалось загрузить заказы." }, { status: 500 });
  }
  // Готовые ролики клиент видит только после «Готов», пока админ загружает — не показываем.
  const rows = ((data ?? []) as Array<{ status: string; promo_results?: unknown[] }>).map((r) =>
    r.status === "ready" ? r : { ...r, promo_results: [] }
  );
  return NextResponse.json({
    ok: true,
    draft: rows.find((r) => r.status === "draft") ?? null,
    orders: rows.filter((r) => r.status !== "draft")
  });
}

/** Начать заказ: возвращает существующий черновик или создаёт новый. */
export async function POST(request: NextRequest): Promise<Response> {
  const ctx = await requirePromoActor(request);
  if (!ctx.ok) return ctx.response;

  const settings = await loadPromoSettings(ctx.admin);
  if (!settings.is_enabled) {
    return NextResponse.json({ ok: false, error: "Заказ промо сейчас недоступен." }, { status: 409 });
  }

  const filter = await promoOwnerFilter(ctx.admin, ctx.actor);
  const { data: existing, error: findErr } = await ctx.admin
    .from("promo_orders")
    .select(PROMO_ORDER_SELECT)
    .or(filter)
    .eq("status", "draft")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (findErr) {
    console.error("[promo/orders] find draft:", findErr.message);
    return NextResponse.json({ ok: false, error: "Не удалось начать заказ." }, { status: 500 });
  }
  if (existing) return NextResponse.json({ ok: true, order: existing, snippets: await snippetsOf(ctx, existing) });

  const owner = await promoOwnerFields(ctx.admin, ctx.actor);
  const { data: created, error: insErr } = await ctx.admin
    .from("promo_orders")
    .insert({ ...owner, status: "draft" })
    .select(PROMO_ORDER_SELECT)
    .single();
  if (insErr || !created) {
    console.error("[promo/orders] create:", insErr?.message);
    return NextResponse.json({ ok: false, error: "Не удалось начать заказ." }, { status: 500 });
  }
  return NextResponse.json({ ok: true, order: created, snippets: [] }, { status: 201 });
}

async function snippetsOf(
  ctx: { admin: import("@supabase/supabase-js").SupabaseClient },
  order: unknown
): Promise<unknown[]> {
  const id = (order as { id: number }).id;
  const { data } = await ctx.admin
    .from("promo_snippets")
    .select("idx, start_sec, end_sec")
    .eq("order_id", id)
    .order("idx", { ascending: true });
  return data ?? [];
}
