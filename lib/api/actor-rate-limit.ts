import { NextResponse } from "next/server";
import { rateLimitHit } from "@/lib/server/rate-limit";
import type { ReleaseActor } from "@/lib/release-ownership.server";

/**
 * Лимиты на пользователя: [окно в секундах, максимум]. Подобраны с большим запасом к обычной работе
 * (альбом — до 100 треков), отсекают только скрипты и зациклившийся клиент.
 */
const LIMITS = {
  feedback: [3600, 10],
  "create-draft": [3600, 60],
  "file-upload": [3600, 300],
  submit: [600, 30],
  "promo-order": [3600, 20],
  "link-account": [900, 10]
} as const satisfies Record<string, readonly [number, number]>;

export const TOO_MANY_REQUESTS = "Слишком много запросов. Подожди немного и попробуй ещё раз.";

export async function isActorWithinLimit(actor: ReleaseActor, action: keyof typeof LIMITS): Promise<boolean> {
  const who = actor.kind === "telegram" ? `tg:${actor.telegramUserId}` : `web:${actor.authUserId}`;
  const [windowSeconds, max] = LIMITS[action];
  return rateLimitHit(`${action}:${who}`, windowSeconds, max);
}

/** Ответ 429, если пользователь превысил лимит; `null` — можно продолжать. */
export async function rejectIfTooMany(actor: ReleaseActor, action: keyof typeof LIMITS): Promise<Response | null> {
  if (await isActorWithinLimit(actor, action)) return null;
  return NextResponse.json(
    { ok: false, error: TOO_MANY_REQUESTS },
    { status: 429, headers: { "Retry-After": String(LIMITS[action][0]) } }
  );
}
