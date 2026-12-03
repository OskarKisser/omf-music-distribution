import { NextResponse } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { loadPromoSettings } from "@/lib/promo/settings.server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Витрина вкладки «Промо-сторис»: включена ли услуга, цена, менеджер для оплаты и примеры. */
export async function GET(): Promise<Response> {
  const admin = createSupabaseAdmin();
  if (!admin) return NextResponse.json({ ok: false, error: "Server misconfigured" }, { status: 503 });

  const settings = await loadPromoSettings(admin);
  const { data, error } = await admin
    .from("promo_examples")
    .select("id, video_url, poster_url, style, mood, sort")
    .eq("is_active", true)
    .order("sort", { ascending: true })
    .order("id", { ascending: true });
  if (error) console.error("[promo/catalog] examples:", error.message);

  return NextResponse.json({ ok: true, settings, examples: data ?? [] });
}
