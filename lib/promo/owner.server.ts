import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getTelegramAuthContextFromRequest } from "@/lib/api/with-telegram-auth";
import { resolveReleaseActor } from "@/lib/api/resolve-submit-actor";
import type { ReleaseActor } from "@/lib/release-ownership.server";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import type { PromoOrderRow } from "@/lib/promo/order";

/**
 * Кто заказывает промо: Mini App (Telegram) или веб-аккаунт.
 * Заказывать может любой пользователь бота, релиз через нас не нужен.
 */
export type PromoActor = ReleaseActor & { telegramUsername?: string | null };

export type PromoRouteContext =
  | { ok: true; actor: PromoActor; admin: SupabaseClient }
  | { ok: false; response: Response };

export async function requirePromoActor(request: NextRequest): Promise<PromoRouteContext> {
  const actor = await resolveReleaseActor(request);
  if (!actor) {
    return { ok: false, response: NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 }) };
  }
  const admin = createSupabaseAdmin();
  if (!admin) {
    return { ok: false, response: NextResponse.json({ ok: false, error: "Server misconfigured" }, { status: 503 }) };
  }
  const username =
    actor.kind === "telegram" ? getTelegramAuthContextFromRequest(request)?.user.username ?? null : null;
  return { ok: true, actor: { ...actor, telegramUsername: username }, admin };
}

/** Поля владельца для нового заказа: связываем Telegram и веб-аккаунт, если они привязаны друг к другу. */
export async function promoOwnerFields(
  admin: SupabaseClient,
  actor: PromoActor
): Promise<{ telegram_id: number | null; telegram_username: string | null; user_uuid: string | null }> {
  if (actor.kind === "telegram") {
    const { data } = await admin
      .from("users")
      .select("id")
      .eq("telegram_id", actor.telegramUserId)
      .limit(1)
      .maybeSingle();
    return {
      telegram_id: actor.telegramUserId,
      telegram_username: actor.telegramUsername ?? null,
      user_uuid: (data as { id?: string } | null)?.id ?? null
    };
  }
  const { data } = await admin
    .from("users")
    .select("telegram_id, telegram_username")
    .eq("id", actor.authUserId)
    .maybeSingle();
  const row = data as { telegram_id?: number | string | null; telegram_username?: string | null } | null;
  const tid = row?.telegram_id == null ? null : Number(row.telegram_id);
  return {
    telegram_id: tid != null && Number.isFinite(tid) && tid > 0 ? tid : null,
    telegram_username: row?.telegram_username ?? null,
    user_uuid: actor.authUserId
  };
}

/**
 * Условие PostgREST `or(...)` для заказов этого пользователя.
 * Telegram: по telegram_id и по веб-профилям, привязанным к этому Telegram.
 */
export async function promoOwnerFilter(admin: SupabaseClient, actor: PromoActor): Promise<string> {
  if (actor.kind === "web") return `user_uuid.eq.${actor.authUserId}`;
  const parts = [`telegram_id.eq.${actor.telegramUserId}`];
  const { data } = await admin.from("users").select("id").eq("telegram_id", actor.telegramUserId).limit(10);
  const uuids = ((data as Array<{ id: string }> | null) ?? []).map((r) => r.id).filter(Boolean);
  if (uuids.length) parts.push(`user_uuid.in.(${uuids.join(",")})`);
  return parts.join(",");
}

export async function isPromoOrderOwner(
  admin: SupabaseClient,
  order: Pick<PromoOrderRow, "telegram_id" | "user_uuid">,
  actor: PromoActor
): Promise<boolean> {
  if (actor.kind === "web") return !!order.user_uuid && order.user_uuid === actor.authUserId;
  if (order.telegram_id != null && String(order.telegram_id) === String(actor.telegramUserId)) return true;
  if (!order.user_uuid) return false;
  const { data } = await admin.from("users").select("telegram_id").eq("id", order.user_uuid).maybeSingle();
  const tid = (data as { telegram_id?: number | string | null } | null)?.telegram_id;
  return tid != null && String(tid) === String(actor.telegramUserId);
}

export const PROMO_ORDER_SELECT =
  "id, status, telegram_id, telegram_username, user_uuid, style, mood, artist, title, tag_kind, tag_date, artist_below, comment, cover_url, cover_filename, cover_mime, cover_bytes, cover_width, cover_height, track_url, track_filename, track_mime, track_bytes, track_duration_sec, price_rub, price_mode, created_at, submitted_at, paid_at, ready_at, cancelled_at, files_purged_at";

/** Заказ текущего пользователя или готовый ответ 400/404/403. */
export async function loadOwnedPromoOrder(
  ctx: { actor: PromoActor; admin: SupabaseClient },
  rawId: string
): Promise<{ ok: true; order: PromoOrderRow & Record<string, unknown> } | { ok: false; response: Response }> {
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) {
    return { ok: false, response: NextResponse.json({ ok: false, error: "Некорректный номер заказа." }, { status: 400 }) };
  }
  const { data, error } = await ctx.admin.from("promo_orders").select(PROMO_ORDER_SELECT).eq("id", id).maybeSingle();
  if (error) {
    console.error("[promo] load order:", error.message);
    return { ok: false, response: NextResponse.json({ ok: false, error: "Не удалось загрузить заказ." }, { status: 500 }) };
  }
  if (!data) {
    return { ok: false, response: NextResponse.json({ ok: false, error: "Заказ не найден." }, { status: 404 }) };
  }
  const order = data as unknown as PromoOrderRow & Record<string, unknown>;
  if (!(await isPromoOrderOwner(ctx.admin, order, ctx.actor))) {
    return { ok: false, response: NextResponse.json({ ok: false, error: "Нет доступа к заказу." }, { status: 403 }) };
  }
  return { ok: true, order };
}
