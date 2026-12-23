import { createHash } from "crypto";
import { notifyAdminError } from "@/lib/admin-notify.server";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { rateLimitHit } from "@/lib/server/rate-limit";

const SAME_ERROR_WINDOW_S = 600;
const NOTIFY_MAX_PER_HOUR = 20;

/**
 * Необработанная ошибка сервера: строка в `error_logs` и сообщение админу в Telegram.
 * Одна и та же ошибка — раз в 10 минут, всего не больше 20 в час.
 * Заголовки и query не пишем: там подпись входа Telegram и токены ссылок.
 */
export async function reportServerError(
  error: unknown,
  request: { path: string; method: string },
  routePath: string
): Promise<void> {
  try {
    const err = error instanceof Error ? error : new Error(String(error));
    const digest = (error as { digest?: unknown } | null)?.digest;
    const path = request.path.split("?")[0];
    const screen = `server ${request.method} ${routePath || path}`;

    const fingerprint = createHash("sha256").update(`${screen}\n${err.message.slice(0, 500)}`).digest("hex").slice(0, 32);
    if (!(await rateLimitHit(`server-error:same:${fingerprint}`, SAME_ERROR_WINDOW_S, 1))) return;

    const admin = createSupabaseAdmin();
    if (admin) {
      const { error: insertError } = await admin.from("error_logs").insert({
        route: path,
        screen_name: screen,
        error_message: err.message.slice(0, 8000),
        stack_trace: err.stack?.slice(0, 32000) ?? null,
        extra: { source: "server", ...(typeof digest === "string" ? { digest } : {}) }
      });
      if (insertError) console.error("[server-error] insert:", insertError.message);
    }
    if (await rateLimitHit("server-error:notify", 3600, NOTIFY_MAX_PER_HOUR)) {
      await notifyAdminError(screen, err.message);
    }
  } catch (e) {
    // Отчёт об ошибке не должен сам ронять запрос.
    console.error("[server-error] report failed:", e instanceof Error ? e.message : e);
  }
}
