import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  dbError: null as null | { message: string },
  allow: true
}));

vi.mock("../lib/supabase-admin", () => ({
  createSupabaseAdmin: () => ({
    from: () => ({ select: () => ({ limit: async () => ({ error: m.dbError }) }) })
  })
}));
vi.mock("../lib/server/rate-limit", () => ({
  rateLimitHit: async () => m.allow,
  clientIpFromRequest: () => "1.1.1.1"
}));

import { GET } from "../app/api/health/route";

const KEYS = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "TELEGRAM_BOT_TOKEN",
  "ADMIN_TELEGRAM_ID",
  "NEXT_PUBLIC_ADMIN_TELEGRAM_ID",
  "SUPABASE_WEBHOOK_SECRET"
];
const env = { ...process.env };

beforeEach(() => {
  for (const k of KEYS) process.env[k] = "x";
  m.dbError = null;
  m.allow = true;
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 })));
});
afterEach(() => {
  process.env = { ...env };
  vi.unstubAllGlobals();
});

describe("GET /api/health", () => {
  it("без deep — только конфиг, сеть не трогаем", async () => {
    const res = await GET(new Request("http://x/api/health"));
    expect(res.status).toBe(200);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("deep=1: база и бот живы — 200", async () => {
    const res = await GET(new Request("http://x/api/health?deep=1"));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ checks: { db: "ok", bot: "ok" } });
  });
  it("deep=1: база упала — 503 без деталей ошибки", async () => {
    m.dbError = { message: "connection refused to 10.0.0.5" };
    const res = await GET(new Request("http://x/api/health?deep=1"));
    expect(res.status).toBe(503);
    expect(JSON.stringify(await res.json())).not.toContain("10.0.0.5");
  });
  it("deep=1: лимит частоты", async () => {
    m.allow = false;
    expect((await GET(new Request("http://x/api/health?deep=1"))).status).toBe(429);
  });
});
