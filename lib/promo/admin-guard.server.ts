import type { NextRequest } from "next/server";
import { requireAdminSupabaseClient, type AdminGuardResult } from "@/lib/admin-release-api-guard";
import { getTelegramAuthContextFromRequest } from "@/lib/api/with-telegram-auth";

/** Админ (Telegram ADMIN_TELEGRAM_ID, веб-роль admin или подписанная ссылка на скачивание). */
export function requirePromoAdmin(request: NextRequest): Promise<AdminGuardResult> {
  return requireAdminSupabaseClient(request, getTelegramAuthContextFromRequest(request));
}

export function parsePromoOrderId(raw: string): number | null {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}
