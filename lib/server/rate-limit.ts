import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseAdmin } from "@/lib/supabase-admin";

/**
 * Ограничение частоты: счётчик в Postgres (`rate_limit_hit`, атомарный upsert по ключу и окну).
 * Если база недоступна — запасной счётчик в памяти инстанса (Fluid Compute переиспользует инстансы),
 * чтобы сбой БД не открывал шлюз для спама, но и не ронял сам запрос.
 */

const memory = new Map<string, { windowStart: number; hits: number }>();
const MEMORY_MAX_KEYS = 5000;

function memoryHit(key: string, windowSeconds: number, max: number, now: number): boolean {
  const windowStart = Math.floor(now / 1000 / windowSeconds) * windowSeconds;
  const cur = memory.get(key);
  if (!cur || cur.windowStart !== windowStart) {
    if (memory.size >= MEMORY_MAX_KEYS) memory.clear();
    memory.set(key, { windowStart, hits: 1 });
    return 1 <= max;
  }
  cur.hits += 1;
  return cur.hits <= max;
}

/** true — попытка в лимите (можно выполнять), false — превышен лимит `max` за окно `windowSeconds`. */
export async function rateLimitHit(key: string, windowSeconds: number, max: number): Promise<boolean> {
  const now = Date.now();
  // Память проверяем всегда: дешёвый первый барьер от очевидного флуда в один инстанс.
  if (!memoryHit(`m:${key}`, windowSeconds, max, now)) return false;
  const admin = createSupabaseAdmin();
  if (!admin) return true;
  try {
    const { data, error } = await admin.rpc("rate_limit_hit", {
      p_key: key,
      p_window_seconds: windowSeconds,
      p_max: max
    });
    if (error) {
      console.warn("[rate-limit] rpc:", error.message);
      return true;
    }
    return data !== false;
  } catch (e) {
    console.warn("[rate-limit] rpc exception:", e instanceof Error ? e.message : e);
    return true;
  }
}

/** Вернуть попытку, засчитанную rateLimitHit: действие не выполнилось и не должно занимать лимит. */
export async function rateLimitUndo(key: string, windowSeconds: number): Promise<void> {
  const windowStart = Math.floor(Date.now() / 1000 / windowSeconds) * windowSeconds;
  const cur = memory.get(`m:${key}`);
  if (cur && cur.windowStart === windowStart && cur.hits > 0) cur.hits -= 1;
  const admin = createSupabaseAdmin();
  if (!admin) return;
  try {
    const { error } = await admin.rpc("rate_limit_undo", { p_key: key, p_window_seconds: windowSeconds });
    if (error) console.warn("[rate-limit] undo:", error.message);
  } catch (e) {
    console.warn("[rate-limit] undo exception:", e instanceof Error ? e.message : e);
  }
}

/** Самое длинное окно лимита — сутки, поэтому счётчики старше двух суток уже ни на что не влияют. */
export async function purgeOldRateLimits(admin: SupabaseClient, now: Date): Promise<{ deleted: number }> {
  const before = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000).toISOString();
  const { count, error } = await admin.from("rate_limits").delete({ count: "exact" }).lt("window_start", before);
  if (error) throw new Error(error.message);
  return { deleted: count ?? 0 };
}

/**
 * IP клиента. На Vercel x-real-ip и x-vercel-forwarded-for выставляет сама платформа
 * (клиентские значения перезаписываются), поэтому они идут первыми; x-forwarded-for — запасной вариант.
 */
export function clientIpFromRequest(request: Request): string {
  const real = request.headers.get("x-real-ip")?.trim();
  if (real) return real;
  const vercel = request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
  if (vercel) return vercel;
  const fwd = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || "unknown";
}
