import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createSupabaseMock, type MockCall, type MockResult } from "./helpers/supabase-mock";

const requireAdminSupabaseClient = vi.fn();
const callBot = vi.fn();
const blobHead = vi.fn();
const blobDel = vi.fn();

vi.mock("../lib/admin-release-api-guard", () => ({
  requireAdminSupabaseClient: (...a: unknown[]) => requireAdminSupabaseClient(...a)
}));
vi.mock("../lib/api/with-telegram-auth", () => ({ getTelegramAuthContextFromRequest: () => null }));
vi.mock("../lib/admin", () => ({ getExpectedAdminTelegramId: () => 999 }));
vi.mock("../lib/telegram-bot.server", () => ({
  escapeHtml: (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"),
  sendTelegramBotMessage: (o: unknown) => callBot("sendMessage", o),
  sendTelegramBotVideoFromUrl: (o: unknown) => callBot("sendVideo", o)
}));
vi.mock("@vercel/blob", () => ({
  head: (...a: unknown[]) => blobHead(...a),
  del: (...a: unknown[]) => blobDel(...a)
}));

const BLOB = "https://s.public.blob.vercel-storage.com";
const ORDER = { id: 42, status: "in_progress", telegram_id: "555", artist: "Areté", title: "против нас" };
const SNIPPETS = [
  { idx: 0, start_sec: 51, end_sec: 67 },
  { idx: 1, start_sec: 90, end_sec: 110 }
];
const ALL_RESULTS = SNIPPETS.flatMap((s) =>
  (["full", "light"] as const).map((v) => ({ snippet_idx: s.idx, variant: v, url: `${BLOB}/promo/42/result-${s.idx}-${v}-x.mp4` }))
);

function admin(opts: { order?: object | null; results?: unknown[]; updateReturns?: unknown } = {}) {
  const order = opts.order === undefined ? ORDER : opts.order;
  const db = createSupabaseMock((call: MockCall): MockResult => {
    if (call.table === "promo_orders" && call.op === "update") {
      return { data: "updateReturns" in opts ? opts.updateReturns : { ...order, ...(call.payload as object) }, error: null };
    }
    if (call.table === "promo_orders") return { data: order, error: null };
    if (call.table === "promo_snippets") {
      const idx = call.filters.find((f) => f[0] === "eq" && f[1] === "idx");
      return { data: idx ? SNIPPETS.find((s) => s.idx === idx[2]) ?? null : SNIPPETS, error: null };
    }
    if (call.table === "promo_results" && call.op === "select") {
      const one = call.filters.some((f) => f[0] === "eq" && f[1] === "variant");
      return { data: one ? null : opts.results ?? ALL_RESULTS, error: null };
    }
    if (call.table === "promo_results" && call.op === "upsert") return { data: call.payload, error: null };
    return { data: null, error: null };
  });
  requireAdminSupabaseClient.mockResolvedValue({ ok: true, supabase: db.client });
  return db;
}

const params = { params: Promise.resolve({ orderId: "42" }) };
const post = (path: string, body: unknown) =>
  new NextRequest(`https://app.example.com${path}`, { method: "POST", body: JSON.stringify(body) });

beforeEach(() => {
  requireAdminSupabaseClient.mockReset();
  callBot.mockReset().mockResolvedValue({ ok: true });
  blobHead.mockReset();
  blobDel.mockReset().mockResolvedValue(undefined);
});

describe("promoResultsComplete", () => {
  it("нужны обе версии каждого отрезка", async () => {
    const { promoResultsComplete } = await import("@/lib/promo/order");
    expect(promoResultsComplete(SNIPPETS, ALL_RESULTS)).toBe(true);
    expect(promoResultsComplete(SNIPPETS, ALL_RESULTS.slice(0, 3))).toBe(false);
    expect(promoResultsComplete([], [])).toBe(false);
  });
});

describe("POST /api/admin/promo/orders/:id/results", () => {
  const body = { snippet_idx: 0, variant: "light", url: `${BLOB}/promo/42/result-0-light-AbC.mp4` };

  it("сохраняет ролик с размером из хранилища", async () => {
    const db = admin();
    blobHead.mockResolvedValue({ url: body.url, pathname: "promo/42/result-0-light-AbC.mp4", contentType: "video/mp4", size: 40 * 1024 * 1024 });
    const { POST } = await import("@/app/api/admin/promo/orders/[orderId]/results/route");
    const r = await POST(post("/api/admin/promo/orders/42/results", body), params);
    expect(r.status).toBe(200);
    const up = db.calls.find((c) => c.table === "promo_results" && c.op === "upsert");
    expect(up?.payload).toMatchObject({ order_id: 42, snippet_idx: 0, variant: "light", bytes: 40 * 1024 * 1024 });
  });

  it("лёгкая версия больше 50 МБ — отказ и файл удаляется", async () => {
    admin();
    blobHead.mockResolvedValue({ url: body.url, pathname: "promo/42/result-0-light-AbC.mp4", contentType: "video/mp4", size: 51 * 1024 * 1024 });
    const { POST } = await import("@/app/api/admin/promo/orders/[orderId]/results/route");
    expect((await POST(post("/api/admin/promo/orders/42/results", body), params)).status).toBe(400);
    expect(blobDel).toHaveBeenCalledWith(body.url);
  });

  it("файл другого заказа не принимаем", async () => {
    admin();
    blobHead.mockResolvedValue({ url: body.url, pathname: "promo/7/result-0-light-AbC.mp4", contentType: "video/mp4", size: 1000 });
    const { POST } = await import("@/app/api/admin/promo/orders/[orderId]/results/route");
    expect((await POST(post("/api/admin/promo/orders/42/results", body), params)).status).toBe(400);
  });

  it("409, если заказ не в работе", async () => {
    admin({ order: { ...ORDER, status: "awaiting_payment" } });
    const { POST } = await import("@/app/api/admin/promo/orders/[orderId]/results/route");
    expect((await POST(post("/api/admin/promo/orders/42/results", body), params)).status).toBe(409);
    expect(blobHead).not.toHaveBeenCalled();
  });
});

describe("POST /api/admin/promo/orders/:id/ready", () => {
  it("статус «Готов», бот шлёт лёгкие версии по порядку и сообщение с кнопкой", async () => {
    const db = admin();
    const { POST } = await import("@/app/api/admin/promo/orders/[orderId]/ready/route");
    const r = await POST(post("/api/admin/promo/orders/42/ready", {}), params);
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ sent: 2, total: 2, notified: true });

    const upd = db.calls.find((c) => c.table === "promo_orders" && c.op === "update");
    expect(upd?.payload).toMatchObject({ status: "ready" });
    expect(upd?.filters).toContainEqual(["eq", "status", "in_progress"]);

    expect(callBot.mock.calls.map((c) => c[0])).toEqual(["sendVideo", "sendVideo", "sendMessage"]);
    const v1 = callBot.mock.calls[0][1] as { chatId: string; videoUrl: string; caption: string };
    expect(v1.chatId).toBe("555");
    expect(v1.videoUrl).toContain("result-0-light");
    expect(v1.caption).toBe("Ролик 1 из 2 · 0:51–1:07");
    expect((callBot.mock.calls[2][1] as { text: string }).text).toContain("Ролики готовы");

    const sent = db.calls.find((c) => c.table === "promo_results" && c.op === "update");
    expect(sent?.filters).toContainEqual(["in", "snippet_idx", [0, 1]]);
  });

  it("400, пока загружены не все версии — клиенту не пишем", async () => {
    admin({ results: ALL_RESULTS.slice(0, 3) });
    const { POST } = await import("@/app/api/admin/promo/orders/[orderId]/ready/route");
    expect((await POST(post("/api/admin/promo/orders/42/ready", {}), params)).status).toBe(400);
    expect(callBot).not.toHaveBeenCalled();
  });

  it("409 при повторном нажатии", async () => {
    admin({ updateReturns: null });
    const { POST } = await import("@/app/api/admin/promo/orders/[orderId]/ready/route");
    expect((await POST(post("/api/admin/promo/orders/42/ready", {}), params)).status).toBe(409);
    expect(callBot).not.toHaveBeenCalled();
  });

  it("если видео не ушло, статус всё равно «Готов», а sent_at не ставим", async () => {
    const db = admin();
    callBot.mockImplementation(async (m: string) => (m === "sendVideo" ? { ok: false, error: "too big" } : { ok: true }));
    const { POST } = await import("@/app/api/admin/promo/orders/[orderId]/ready/route");
    const r = await POST(post("/api/admin/promo/orders/42/ready", {}), params);
    expect(await r.json()).toMatchObject({ sent: 0, notified: true });
    expect(db.calls.some((c) => c.table === "promo_results" && c.op === "update")).toBe(false);
  });
});

describe("purgeOldPromoFiles", () => {
  it("удаляет файлы старых заказов и помечает заказ", async () => {
    const db = createSupabaseMock((call) => {
      if (call.table === "promo_orders" && call.op === "select") {
        return {
          data: [
            {
              id: 42,
              cover_url: `${BLOB}/promo/42/cover.png`,
              track_url: `${BLOB}/promo/42/track.wav`,
              promo_results: [{ url: `${BLOB}/promo/42/result-0-full.mp4` }, { url: "https://evil.example.com/x.mp4" }]
            }
          ],
          error: null
        };
      }
      return { data: null, error: null };
    });
    const { purgeOldPromoFiles } = await import("@/lib/promo/cleanup.server");
    const r = await purgeOldPromoFiles(db.client as never, new Date("2027-02-01T00:00:00Z"));
    expect(r).toEqual({ purged: 1, failed: 0 });
    expect(blobDel).toHaveBeenCalledWith([
      `${BLOB}/promo/42/cover.png`,
      `${BLOB}/promo/42/track.wav`,
      `${BLOB}/promo/42/result-0-full.mp4`
    ]);
    const sel = db.calls[0];
    expect(String(sel.filters.find((f) => f[0] === "or")?.[1])).toContain("ready_at.lt.2027-01-02");
    const upd = db.calls.find((c) => c.table === "promo_orders" && c.op === "update");
    expect(upd?.payload).toMatchObject({ cover_url: null, track_url: null });
    expect(db.calls.some((c) => c.table === "promo_results" && c.op === "delete")).toBe(true);
  });
});
