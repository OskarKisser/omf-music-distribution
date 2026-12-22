import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../lib/server/rate-limit", () => ({ rateLimitHit: async () => true }));
import { NextRequest } from "next/server";
import { createSupabaseMock, type MockCall, type MockResult } from "./helpers/supabase-mock";

const resolveReleaseActor = vi.fn();
const createSupabaseAdmin = vi.fn();
const sendTelegramBotMessage = vi.fn();
const rpc = vi.fn();

vi.mock("../lib/api/resolve-submit-actor", () => ({
  resolveReleaseActor: (...a: unknown[]) => resolveReleaseActor(...a)
}));
vi.mock("../lib/supabase-admin", () => ({
  createSupabaseAdmin: () => createSupabaseAdmin()
}));
vi.mock("../lib/api/with-telegram-auth", () => ({
  getTelegramAuthContextFromRequest: () => null
}));
vi.mock("../lib/admin", () => ({
  getExpectedAdminTelegramId: () => 999
}));
vi.mock("../lib/telegram-bot.server", () => ({
  escapeHtml: (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"),
  sendTelegramBotMessage: (...a: unknown[]) => sendTelegramBotMessage(...a)
}));

const READY = {
  id: 42,
  status: "draft",
  telegram_id: "1",
  telegram_username: "arete_music",
  user_uuid: null,
  style: "card",
  mood: "energetic",
  artist: "Areté",
  title: "<против нас>",
  tag_kind: "date",
  tag_date: "12.12",
  artist_below: false,
  comment: "",
  cover_url: "https://s.public.blob.vercel-storage.com/promo/42/cover-a.jpg",
  cover_mime: "image/jpeg",
  cover_width: 3000,
  cover_height: 3000,
  track_url: "https://s.public.blob.vercel-storage.com/promo/42/track-a.wav",
  track_mime: "audio/wav",
  track_duration_sec: 200
};
const SNIPPETS = [
  { idx: 0, start_sec: 51, end_sec: 67 },
  { idx: 1, start_sec: 88, end_sec: 104 }
];

function mockDb(opts: { order: Record<string, unknown>; snippets?: unknown[]; enabled?: boolean; raced?: boolean }) {
  let status = String(opts.order.status);
  const db = createSupabaseMock((call: MockCall): MockResult => {
    if (call.table === "promo_settings") {
      return {
        data: { is_enabled: opts.enabled ?? true, price_rub: 1500, price_mode: "per_video", manager_username: "omf_manager" },
        error: null
      };
    }
    if (call.table === "promo_snippets") return { data: opts.snippets ?? SNIPPETS, error: null };
    if (call.table === "promo_orders") return { data: { ...opts.order, status }, error: null };
    return { data: [], error: null };
  });
  // promo_submit_order: цену считает база по своим отрезкам; при гонке возвращает пустой набор.
  rpc.mockImplementation(async (_fn: string, args: { p_price_rub: number; p_price_mode: string }) => {
    if (opts.raced || status !== "draft") {
      status = "awaiting_payment";
      return { data: [], error: null };
    }
    status = "awaiting_payment";
    const n = (opts.snippets ?? SNIPPETS).length;
    const price = args.p_price_mode === "per_video" ? args.p_price_rub * n : args.p_price_rub;
    return { data: [{ ...opts.order, status, price_rub: price, price_mode: args.p_price_mode }], error: null };
  });
  createSupabaseAdmin.mockReturnValue({ ...(db.client as object), rpc });
  return db;
}

const req = () => new NextRequest("http://localhost/api/promo/orders/42/submit", { method: "POST", body: "{}" });
const params = { params: Promise.resolve({ orderId: "42" }) };

describe("POST /api/promo/orders/:id/submit", () => {
  beforeEach(() => {
    resolveReleaseActor.mockReset().mockResolvedValue({ kind: "telegram", telegramUserId: 1 });
    createSupabaseAdmin.mockReset();
    sendTelegramBotMessage.mockReset().mockResolvedValue({ ok: true });
    rpc.mockReset();
  });

  it("оформляет: цена за ролик × отрезки, статус и сообщение админу", async () => {
    mockDb({ order: READY });
    const { POST } = await import("@/app/api/promo/orders/[orderId]/submit/route");
    const r = await POST(req(), params);
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.managerUsername).toBe("omf_manager");
    expect(rpc).toHaveBeenCalledWith("promo_submit_order", { p_order_id: 42, p_price_rub: 1500, p_price_mode: "per_video" });
    expect(body.order).toMatchObject({ status: "awaiting_payment", price_rub: 3000 });
    expect(sendTelegramBotMessage).toHaveBeenCalledTimes(1);
    const msg = sendTelegramBotMessage.mock.calls[0][0] as { chatId: string; text: string };
    expect(msg.chatId).toBe("999");
    expect(msg.text).toContain("Новый заказ промо #42");
    expect(msg.text).toContain("Areté — &lt;против нас&gt;");
    expect(msg.text).toContain("Card, Энергичный");
    expect(msg.text).toContain("OUT 12.12, ник над названием");
    expect(msg.text).toContain("0:51–1:07, 1:28–1:44");
    expect(msg.text).toMatch(/Сумма: 3\s000\s₽/u);
    expect(msg.text).toContain("@arete_music");
  });

  it("400 с первым пробелом, если заказ не дозаполнен", async () => {
    mockDb({ order: { ...READY, mood: null }, snippets: [] });
    const { POST } = await import("@/app/api/promo/orders/[orderId]/submit/route");
    const r = await POST(req(), params);
    expect(r.status).toBe(400);
    const body = await r.json();
    expect(body.error).toBe("Выберите настроение.");
    expect(body.problems).toContain("Добавьте хотя бы один отрезок.");
    expect(sendTelegramBotMessage).not.toHaveBeenCalled();
  });

  it("409 если услуга выключена", async () => {
    mockDb({ order: READY, enabled: false });
    const { POST } = await import("@/app/api/promo/orders/[orderId]/submit/route");
    expect((await POST(req(), params)).status).toBe(409);
  });

  it("повторное нажатие не шлёт второе сообщение", async () => {
    mockDb({ order: { ...READY, status: "awaiting_payment" } });
    const { POST } = await import("@/app/api/promo/orders/[orderId]/submit/route");
    const r = await POST(req(), params);
    expect(r.status).toBe(200);
    expect((await r.json()).already).toBe(true);
    expect(sendTelegramBotMessage).not.toHaveBeenCalled();
  });

  it("гонка двух запросов: второй не шлёт сообщение", async () => {
    mockDb({ order: READY, raced: true });
    const { POST } = await import("@/app/api/promo/orders/[orderId]/submit/route");
    const r = await POST(req(), params);
    expect((await r.json()).already).toBe(true);
    expect(sendTelegramBotMessage).not.toHaveBeenCalled();
  });
});
