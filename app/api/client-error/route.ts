import { createHash } from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { notifyAdminError } from "@/lib/admin-notify.server";
import { createClient } from "@supabase/supabase-js";
import { supabaseNoStoreFetch } from "@/lib/supabase-no-store-fetch";
import { clientIpFromRequest, rateLimitHit } from "@/lib/server/rate-limit";

/** С одного адреса — не больше 30 отчётов за 10 минут (страница в цикле ошибок шлёт их пачкой). */
const PER_IP_MAX = 30;
const PER_IP_WINDOW_S = 600;
/** Одна и та же ошибка уходит админу в Telegram не чаще раза в 10 минут (подробнее — maybeNotifyAdmin). */
const SAME_ERROR_WINDOW_S = 600;
const NOTIFY_MAX_PER_HOUR = 20;
const NOTIFY_MAX_PER_IP_HOUR = 5;

const bodySchema = z.object({
  userId: z.number().int().nullable().optional(),
  route: z.string().nullable().optional(),
  screenName: z.string().max(512).nullable().optional(),
  errorMessage: z.string().min(1).max(8000),
  stackTrace: z.string().max(32000).nullable().optional(),
  componentStack: z.string().max(32000).nullable().optional(),
  extra: z.record(z.string(), z.unknown()).nullable().optional()
});

/**
 * Уведомление админу в Telegram. Строка в error_logs пишется всегда, режем только сообщения:
 * дубликаты — раз в 10 минут, с одного IP — не больше 5 в час (один шумный клиент не съест общий бюджет),
 * всего — 20 в час. Если общий бюджет кончился, один раз за час приходит явное «уведомления приглушены»,
 * чтобы флуд не мог тихо спрятать настоящие ошибки.
 */
async function maybeNotifyAdmin(ip: string, fingerprint: string, screenName: string, errorMessage: string) {
  // Сначала бюджет IP: один адрес не может занять слоты дедупликации чужих ошибок сверх своего лимита.
  // Отброшенное по любому лимиту ведёт к разовому «приглушено», а не к тишине.
  const allowed =
    (await rateLimitHit(`client-error:notify-ip:${ip}`, 3600, NOTIFY_MAX_PER_IP_HOUR)) &&
    (await rateLimitHit("client-error:notify", 3600, NOTIFY_MAX_PER_HOUR));
  if (allowed) {
    if (await rateLimitHit(`client-error:same:${fingerprint}`, SAME_ERROR_WINDOW_S, 1)) {
      await notifyAdminError(screenName, errorMessage);
    }
    return;
  }
  if (await rateLimitHit("client-error:notify-muted", 3600, 1)) {
    await notifyAdminError(
      "client-error",
      `Слишком много ошибок клиента за час (лимит ${NOTIFY_MAX_PER_HOUR} всего, ${NOTIFY_MAX_PER_IP_HOUR} с одного IP) — уведомления приглушены до конца часа. Все отчёты есть в error_logs.`
    );
  }
}

export async function POST(req: Request) {
  // Эндпоинт открыт без авторизации (ошибки бывают и до входа) — поэтому лимит по IP.
  if (!(await rateLimitHit(`client-error:ip:${clientIpFromRequest(req)}`, PER_IP_WINDOW_S, PER_IP_MAX))) {
    return NextResponse.json({ ok: false, error: "Too many requests" }, { status: 429 });
  }

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const { userId, route, screenName, errorMessage, stackTrace, componentStack, extra } =
    parsed.data;

  const resolvedScreenName = screenName?.trim() || route || "unknown";

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (url && serviceKey) {
    try {
      const admin = createClient(url, serviceKey, {
        auth: { persistSession: false, autoRefreshToken: false },
        global: { fetch: supabaseNoStoreFetch }
      });
      const fullRow = {
        user_id: userId ?? null,
        route: route ?? null,
        screen_name: resolvedScreenName,
        error_message: errorMessage,
        stack_trace: stackTrace ?? null,
        component_stack: componentStack ?? null,
        extra: extra ?? null
      };
      let { error } = await admin.from("error_logs").insert(fullRow);
      if (error && /component_stack|schema cache|could not find.*column/i.test(error.message)) {
        ({ error } = await admin.from("error_logs").insert({
          user_id: userId ?? null,
          route: route ?? null,
          error_message: errorMessage,
          stack_trace: stackTrace ?? null,
          extra: extra ?? null
        }));
      }
      if (error && /screen_name|schema cache|could not find.*column/i.test(error.message)) {
        ({ error } = await admin.from("error_logs").insert({
          user_id: userId ?? null,
          route: route ?? null,
          error_message: errorMessage,
          stack_trace: stackTrace ?? null,
          extra: extra ?? null
        }));
      }
      if (error) {
        console.error("[client-error] Supabase insert failed:", error.message);
      }
    } catch (e) {
      console.error("[client-error] insert exception:", e);
    }
  } else {
    console.error("[client-error] no service role, server log only:", {
      userId,
      route,
      screen_name: resolvedScreenName,
      errorMessage
    });
  }

  const fingerprint = createHash("sha256")
    .update(`${resolvedScreenName}\n${errorMessage.slice(0, 500)}`)
    .digest("hex")
    .slice(0, 32);
  await maybeNotifyAdmin(clientIpFromRequest(req), fingerprint, resolvedScreenName, errorMessage);
  return NextResponse.json({ ok: true }, { status: 200 });
}
