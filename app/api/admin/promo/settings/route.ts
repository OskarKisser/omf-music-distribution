import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAdminSupabaseClient } from "@/lib/admin-release-api-guard";
import { getTelegramAuthContextFromRequest } from "@/lib/api/with-telegram-auth";
import { loadPromoSettings } from "@/lib/promo/settings.server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<Response> {
  const guard = await requireAdminSupabaseClient(request, getTelegramAuthContextFromRequest(request));
  if (!guard.ok) return guard.response;
  return NextResponse.json({ ok: true, settings: await loadPromoSettings(guard.supabase) });
}

const putSchema = z
  .object({
    is_enabled: z.boolean(),
    price_rub: z.number().int().min(0).max(1_000_000),
    price_mode: z.enum(["per_video", "per_order"]),
    // Username менеджера без @; «@name» и ссылку t.me/name тоже принимаем.
    manager_username: z
      .string()
      .transform((s) => s.trim().replace(/^https?:\/\/t\.me\//i, "").replace(/^@/, ""))
      .refine((s) => s === "" || /^[A-Za-z0-9_]{5,32}$/.test(s), "Username: 5–32 латинских букв, цифр или _.")
      .transform((s) => (s === "" ? null : s))
  })
  .partial()
  .strict();

export async function PUT(request: NextRequest): Promise<Response> {
  const guard = await requireAdminSupabaseClient(request, getTelegramAuthContextFromRequest(request));
  if (!guard.ok) return guard.response;

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = putSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message ?? "Некорректные данные." }, { status: 400 });
  }

  const { error } = await guard.supabase
    .from("promo_settings")
    .upsert({ id: 1, ...parsed.data, updated_at: new Date().toISOString() });
  if (error) {
    console.error("[admin/promo/settings] save:", error.message);
    return NextResponse.json({ ok: false, error: "Не удалось сохранить настройки." }, { status: 500 });
  }
  return NextResponse.json({ ok: true, settings: await loadPromoSettings(guard.supabase) });
}
