import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { PROMO_MOODS, PROMO_STYLES } from "@/lib/promo/order";
import { isPromoBlobUrl } from "@/lib/promo/blob-url";
import { requirePromoAdmin } from "@/lib/promo/admin-guard.server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const EXAMPLE_SELECT = "id, video_url, poster_url, style, mood, sort, is_active, created_at";

/** Все примеры, включая скрытые. */
export async function GET(request: NextRequest): Promise<Response> {
  const guard = await requirePromoAdmin(request);
  if (!guard.ok) return guard.response;
  const { data, error } = await guard.supabase
    .from("promo_examples")
    .select(EXAMPLE_SELECT)
    .order("sort", { ascending: true })
    .order("id", { ascending: true });
  if (error) return NextResponse.json({ ok: false, error: "Не удалось загрузить примеры." }, { status: 500 });
  return NextResponse.json({ ok: true, examples: data ?? [] });
}

const createSchema = z.object({
  video_url: z.string().url().refine(isPromoBlobUrl, "Видео должно быть загружено в хранилище."),
  poster_url: z.string().url().refine(isPromoBlobUrl).nullable().optional(),
  style: z.enum(PROMO_STYLES),
  mood: z.enum(PROMO_MOODS)
});

/** Новый пример: видео уже загружено в Blob, сюда приходит его адрес. Встаёт в конец галереи. */
export async function POST(request: NextRequest): Promise<Response> {
  const guard = await requirePromoAdmin(request);
  if (!guard.ok) return guard.response;
  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message ?? "Некорректные данные." }, { status: 400 });
  }
  const { data: last } = await guard.supabase
    .from("promo_examples")
    .select("sort")
    .order("sort", { ascending: false })
    .limit(1)
    .maybeSingle();
  const sort = Number((last as { sort?: number } | null)?.sort ?? 0) + 10;
  const { data, error } = await guard.supabase
    .from("promo_examples")
    .insert({ ...parsed.data, poster_url: parsed.data.poster_url ?? null, sort })
    .select(EXAMPLE_SELECT)
    .single();
  if (error) {
    console.error("[admin/promo/examples] create:", error.message);
    return NextResponse.json({ ok: false, error: "Не удалось добавить пример." }, { status: 500 });
  }
  return NextResponse.json({ ok: true, example: data }, { status: 201 });
}
