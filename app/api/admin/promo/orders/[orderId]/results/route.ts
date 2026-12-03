import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { del, head } from "@vercel/blob";
import { z } from "zod";
import { PROMO_RESULT_LIMITS, isPromoResultPathname } from "@/lib/promo/order";
import { isPromoBlobUrl } from "@/lib/promo/blob-url";
import { parsePromoOrderId, requirePromoAdmin } from "@/lib/promo/admin-guard.server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Params = { params: Promise<{ orderId: string }> };

const bodySchema = z.object({
  snippet_idx: z.number().int().min(0).max(2),
  variant: z.enum(["full", "light"]),
  url: z.string().url()
});

/** Записать загруженный в Blob готовый ролик (полная или лёгкая версия отрезка). */
export async function POST(request: NextRequest, { params }: Params): Promise<Response> {
  const guard = await requirePromoAdmin(request);
  if (!guard.ok) return guard.response;
  const id = parsePromoOrderId((await params).orderId);
  if (!id) return NextResponse.json({ ok: false, error: "Некорректный номер заказа." }, { status: 400 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Некорректные данные." }, { status: 400 });
  const { snippet_idx, variant, url } = parsed.data;
  if (!isPromoBlobUrl(url)) return NextResponse.json({ ok: false, error: "Файл не из хранилища." }, { status: 400 });

  const [orderRes, snippetRes] = await Promise.all([
    guard.supabase.from("promo_orders").select("id, status").eq("id", id).maybeSingle(),
    guard.supabase.from("promo_snippets").select("idx").eq("order_id", id).eq("idx", snippet_idx).maybeSingle()
  ]);
  if (orderRes.error || snippetRes.error) {
    return NextResponse.json({ ok: false, error: "Не удалось загрузить заказ." }, { status: 500 });
  }
  if (!orderRes.data) return NextResponse.json({ ok: false, error: "Заказ не найден." }, { status: 404 });
  if ((orderRes.data as { status: string }).status !== "in_progress") {
    return NextResponse.json({ ok: false, error: "Ролики загружаются, пока заказ в работе." }, { status: 409 });
  }
  if (!snippetRes.data) return NextResponse.json({ ok: false, error: "Такого отрезка в заказе нет." }, { status: 400 });

  let meta: Awaited<ReturnType<typeof head>>;
  try {
    meta = await head(url);
  } catch {
    return NextResponse.json({ ok: false, error: "Файл не найден в хранилище." }, { status: 400 });
  }
  const bad =
    !isPromoResultPathname(meta.pathname, id, snippet_idx, variant) ||
    meta.contentType !== "video/mp4" ||
    meta.size > PROMO_RESULT_LIMITS[variant];
  if (bad) {
    await del(meta.url).catch(() => undefined);
    return NextResponse.json({ ok: false, error: "Файл не подходит для этого ролика." }, { status: 400 });
  }

  const { data: prev } = await guard.supabase
    .from("promo_results")
    .select("url")
    .eq("order_id", id)
    .eq("snippet_idx", snippet_idx)
    .eq("variant", variant)
    .maybeSingle();

  const row = {
    order_id: id,
    snippet_idx,
    variant,
    url: meta.url,
    bytes: meta.size,
    uploaded_at: new Date().toISOString(),
    sent_at: null
  };
  const { data: saved, error } = await guard.supabase
    .from("promo_results")
    .upsert(row, { onConflict: "order_id,snippet_idx,variant" })
    .select("snippet_idx, variant, url, bytes, uploaded_at, sent_at")
    .single();
  if (error) {
    console.error("[admin/promo/results] upsert:", error.message);
    return NextResponse.json({ ok: false, error: "Не удалось сохранить ролик." }, { status: 500 });
  }
  const prevUrl = (prev as { url?: string } | null)?.url;
  if (prevUrl && prevUrl !== meta.url && isPromoBlobUrl(prevUrl)) await del(prevUrl).catch(() => undefined);

  return NextResponse.json({ ok: true, result: saved });
}
