import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { del } from "@vercel/blob";
import { z } from "zod";
import { PROMO_MOODS, PROMO_STYLES } from "@/lib/promo/order";
import { isPromoBlobUrl } from "@/lib/promo/blob-url";
import { parsePromoOrderId, requirePromoAdmin } from "@/lib/promo/admin-guard.server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Params = { params: Promise<{ exampleId: string }> };

const patchSchema = z
  .object({
    style: z.enum(PROMO_STYLES),
    mood: z.enum(PROMO_MOODS),
    sort: z.number().int().min(0).max(1_000_000),
    is_active: z.boolean()
  })
  .partial()
  .strict();

export async function PATCH(request: NextRequest, { params }: Params): Promise<Response> {
  const guard = await requirePromoAdmin(request);
  if (!guard.ok) return guard.response;
  const id = parsePromoOrderId((await params).exampleId);
  if (!id) return NextResponse.json({ ok: false, error: "Некорректный пример." }, { status: 400 });
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Некорректные данные." }, { status: 400 });
  const { data, error } = await guard.supabase
    .from("promo_examples")
    .update(parsed.data)
    .eq("id", id)
    .select("id, video_url, poster_url, style, mood, sort, is_active, created_at")
    .maybeSingle();
  if (error) return NextResponse.json({ ok: false, error: "Не удалось сохранить пример." }, { status: 500 });
  if (!data) return NextResponse.json({ ok: false, error: "Пример не найден." }, { status: 404 });
  return NextResponse.json({ ok: true, example: data });
}

/** Удалить пример вместе с файлами в хранилище. */
export async function DELETE(request: NextRequest, { params }: Params): Promise<Response> {
  const guard = await requirePromoAdmin(request);
  if (!guard.ok) return guard.response;
  const id = parsePromoOrderId((await params).exampleId);
  if (!id) return NextResponse.json({ ok: false, error: "Некорректный пример." }, { status: 400 });
  const { data, error } = await guard.supabase
    .from("promo_examples")
    .delete()
    .eq("id", id)
    .select("video_url, poster_url")
    .maybeSingle();
  if (error) return NextResponse.json({ ok: false, error: "Не удалось удалить пример." }, { status: 500 });
  const row = data as { video_url?: string; poster_url?: string | null } | null;
  const urls = [row?.video_url, row?.poster_url].filter((u): u is string => !!u && isPromoBlobUrl(u));
  if (urls.length) {
    try {
      await del(urls);
    } catch (e) {
      console.error("[admin/promo/examples] delete blobs:", e instanceof Error ? e.message : e);
    }
  }
  return NextResponse.json({ ok: true });
}
