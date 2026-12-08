import { NextResponse } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { clientIpFromRequest, rateLimitHit } from "@/lib/server/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Critical runtime configuration required for the production music distribution app.
 * These are validated for deployment health checks and E2E smoke tests.
 */
const CRITICAL_ENV_KEYS = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "TELEGRAM_BOT_TOKEN",
  "ADMIN_TELEGRAM_ID",
  "NEXT_PUBLIC_ADMIN_TELEGRAM_ID",
  "SUPABASE_WEBHOOK_SECRET"
] as const;

function isMissingEnvKey(key: (typeof CRITICAL_ENV_KEYS)[number]): boolean {
  const value = process.env[key];
  return typeof value !== "string" || value.trim().length === 0;
}

function getMissingCriticalEnvKeys(): string[] {
  return CRITICAL_ENV_KEYS.filter(isMissingEnvKey);
}

const DEEP_TIMEOUT_MS = 5000;

function withTimeout<T>(p: PromiseLike<T>): Promise<T> {
  return Promise.race([
    Promise.resolve(p),
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error("timeout")), DEEP_TIMEOUT_MS))
  ]);
}

async function checkDb(): Promise<boolean> {
  const admin = createSupabaseAdmin();
  if (!admin) return false;
  try {
    const { error } = await withTimeout(admin.from("releases").select("id").limit(1));
    return !error;
  } catch {
    return false;
  }
}

async function checkBot(): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) return false;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/getMe`, {
      cache: "no-store",
      signal: AbortSignal.timeout(DEEP_TIMEOUT_MS)
    });
    const body = (await res.json().catch(() => null)) as { ok?: boolean } | null;
    return res.ok && body?.ok === true;
  } catch {
    return false;
  }
}

/** `?deep=1`: ещё и живые база и бот. Ответ — только ok/fail по компонентам, без деталей. */
async function deepCheck(request: Request): Promise<Response> {
  if (!(await rateLimitHit(`health-deep:${clientIpFromRequest(request)}`, 60, 10))) {
    return NextResponse.json({ status: "error", error: "Too many requests" }, { status: 429 });
  }
  const [db, bot] = await Promise.all([checkDb(), checkBot()]);
  const ok = db && bot;
  return NextResponse.json(
    { status: ok ? "ok" : "error", checks: { db: db ? "ok" : "fail", bot: bot ? "ok" : "fail" } },
    { status: ok ? 200 : 503 }
  );
}

export async function GET(request: Request): Promise<Response> {
  const missing = getMissingCriticalEnvKeys();
  if (missing.length === 0) {
    if (new URL(request.url).searchParams.get("deep") === "1") return deepCheck(request);
    return NextResponse.json({ status: "ok" }, { status: 200 });
  }

  // Do not leak key names in production responses.
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json({ status: "error" }, { status: 500 });
  }

  return NextResponse.json(
    { status: "error", missingCount: missing.length, missingKeys: missing },
    { status: 500 }
  );
}
