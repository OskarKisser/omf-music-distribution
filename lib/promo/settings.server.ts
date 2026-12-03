import type { SupabaseClient } from "@supabase/supabase-js";

export type PromoSettings = {
  is_enabled: boolean;
  price_rub: number;
  price_mode: "per_video" | "per_order";
  manager_username: string | null;
};

export const PROMO_SETTINGS_DEFAULT: PromoSettings = {
  is_enabled: false,
  price_rub: 0,
  price_mode: "per_video",
  manager_username: null
};

/** Настройки услуги (одна строка id = 1). Нет строки или ошибка — услуга выключена. */
export async function loadPromoSettings(admin: SupabaseClient): Promise<PromoSettings> {
  const { data, error } = await admin
    .from("promo_settings")
    .select("is_enabled, price_rub, price_mode, manager_username")
    .eq("id", 1)
    .maybeSingle();
  if (error || !data) {
    if (error) console.error("[promo] settings:", error.message);
    return PROMO_SETTINGS_DEFAULT;
  }
  const row = data as Partial<PromoSettings>;
  return {
    is_enabled: row.is_enabled === true,
    price_rub: Number(row.price_rub ?? 0) || 0,
    price_mode: row.price_mode === "per_order" ? "per_order" : "per_video",
    manager_username: row.manager_username ?? null
  };
}
