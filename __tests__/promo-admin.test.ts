import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import JSZip from "jszip";
import { createSupabaseMock, type MockCall, type MockResult } from "./helpers/supabase-mock";

const requireAdminSupabaseClient = vi.fn();
const sendTelegramBotMessage = vi.fn();

vi.mock("../lib/admin-release-api-guard", () => ({
  requireAdminSupabaseClient: (...a: unknown[]) => requireAdminSupabaseClient(...a)
}));
vi.mock("../lib/api/with-telegram-auth", () => ({
  getTelegramAuthContextFromRequest: () => null
}));
vi.mock("../lib/admin", () => ({ getExpectedAdminTelegramId: () => 999 }));
vi.mock("../lib/telegram-bot.server", () => ({
  escapeHtml: (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"),
  sendTelegramBotMessage: (...a: unknown[]) => sendTelegramBotMessage(...a)
}));

const ORDER = {
  id: 42,
  status: "awaiting_payment",
  telegram_id: "555",
  telegram_username: "arete",
  user_uuid: null,
  style: "story",
  mood: "lyrical",
  artist: "Areté",
  title: "против нас",
  tag_kind: "out_now",
  tag_date: null,
  artist_below: true,
  comment: "",
  cover_url: "https://s.public.blob.vercel-storage.com/promo/42/cover-a.png",
  cover_mime: "image/png",
  cover_width: 3000,
  cover_height: 3000,
  track_url: "https://s.public.blob.vercel-storage.com/promo/42/track-a.wav",
  track_mime: "audio/wav",
  track_duration_sec: 200
};

function admin(order: Record<string, unknown> | null, opts: { updateReturns?: unknown } = {}) {
  const db = createSupabaseMock((call: MockCall): MockResult => {
    if (call.table === "promo_orders" && call.op === "update") {
      return { data: "updateReturns" in opts ? opts.updateReturns : { ...order, ...(call.payload as object) }, error: null };
    }
    if (call.table === "promo_orders") return { data: order, error: null };
    if (call.table === "promo_snippets") return { data: [{ idx: 0, start_sec: 51, end_sec: 67 }], error: null };
    return { data: [], error: null };
  });
  requireAdminSupabaseClient.mockResolvedValue({ ok: true, supabase: db.client });
  return db;
}

const statusReq = (action: string) =>
  new NextRequest("https://app.example.com/api/admin/promo/orders/42/status", {
    method: "POST",
    body: JSON.stringify({ action })
  });
const params = { params: Promise.resolve({ orderId: "42" }) };

describe("promoNextStatus", () => {
  it("разрешает только допустимые переходы", async () => {
    const { promoNextStatus } = await import("@/lib/promo/order");
    expect(promoNextStatus("awaiting_payment", "paid")).toBe("in_progress");
    expect(promoNextStatus("in_progress", "paid")).toBeNull();
    expect(promoNextStatus("awaiting_payment", "cancel")).toBe("cancelled");
    expect(promoNextStatus("in_progress", "cancel")).toBe("cancelled");
    expect(promoNextStatus("ready", "cancel")).toBeNull();
    expect(promoNextStatus("draft", "paid")).toBeNull();
  });
});

describe("POST /api/admin/promo/orders/:id/status", () => {
  beforeEach(() => {
    requireAdminSupabaseClient.mockReset();
    sendTelegramBotMessage.mockReset().mockResolvedValue({ ok: true });
  });

  it("403 не админу", async () => {
    requireAdminSupabaseClient.mockResolvedValue({ ok: false, response: new Response(null, { status: 403 }) });
    const { POST } = await import("@/app/api/admin/promo/orders/[orderId]/status/route");
    expect((await POST(statusReq("paid"), params)).status).toBe(403);
  });

  it("«Оплачено»: статус, время оплаты и сообщение клиенту с кнопкой «Мои заказы»", async () => {
    const db = admin(ORDER);
    const { POST } = await import("@/app/api/admin/promo/orders/[orderId]/status/route");
    const r = await POST(statusReq("paid"), params);
    expect(r.status).toBe(200);
    expect((await r.json()).notified).toBe(true);
    const upd = db.calls.find((c) => c.table === "promo_orders" && c.op === "update");
    expect(upd?.payload).toMatchObject({ status: "in_progress" });
    expect((upd?.payload as Record<string, unknown>).paid_at).toBeTypeOf("string");
    expect(upd?.filters).toContainEqual(["eq", "status", "awaiting_payment"]);
    const msg = sendTelegramBotMessage.mock.calls[0][0] as { chatId: string; text: string; replyMarkup: unknown };
    expect(msg.chatId).toBe("555");
    expect(msg.text).toContain("Оплата получена");
    expect(msg.text).toContain("#42");
    expect(msg.replyMarkup).toEqual({
      inline_keyboard: [[{ text: "Мои заказы", web_app: { url: "https://app.example.com/promo?view=orders" } }]]
    });
  });

  it("«Отменить» из «в работе»", async () => {
    admin({ ...ORDER, status: "in_progress" });
    const { POST } = await import("@/app/api/admin/promo/orders/[orderId]/status/route");
    const r = await POST(statusReq("cancel"), params);
    expect(r.status).toBe(200);
    expect((sendTelegramBotMessage.mock.calls[0][0] as { text: string }).text).toContain("отменён");
  });

  it("409 недопустимый переход, клиенту не пишем", async () => {
    admin({ ...ORDER, status: "ready" });
    const { POST } = await import("@/app/api/admin/promo/orders/[orderId]/status/route");
    expect((await POST(statusReq("cancel"), params)).status).toBe(409);
    expect(sendTelegramBotMessage).not.toHaveBeenCalled();
  });

  it("409 если статус успели сменить параллельно — второе сообщение не уходит", async () => {
    admin(ORDER, { updateReturns: null });
    const { POST } = await import("@/app/api/admin/promo/orders/[orderId]/status/route");
    expect((await POST(statusReq("paid"), params)).status).toBe(409);
    expect(sendTelegramBotMessage).not.toHaveBeenCalled();
  });

  it("веб-клиент без Telegram: статус меняется, сообщения нет", async () => {
    admin({ ...ORDER, telegram_id: null });
    const { POST } = await import("@/app/api/admin/promo/orders/[orderId]/status/route");
    const r = await POST(statusReq("paid"), params);
    expect(r.status).toBe(200);
    expect((await r.json()).notified).toBe(false);
    expect(sendTelegramBotMessage).not.toHaveBeenCalled();
  });
});

describe("GET /api/admin/promo/orders/:id/bundle", () => {
  beforeEach(() => {
    requireAdminSupabaseClient.mockReset();
    vi.unstubAllGlobals();
  });

  it("архив: cover, track и order.json; файлы байт в байт, без сжатия", async () => {
    admin(ORDER);
    const cover = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 250]);
    const track = new Uint8Array(70_000).map((_, i) => (i * 31) % 256);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => new Response(url.includes("cover") ? cover : track, { status: 200 }))
    );
    const { GET } = await import("@/app/api/admin/promo/orders/[orderId]/bundle/route");
    const r = await GET(new NextRequest("http://localhost/api/admin/promo/orders/42/bundle"), params);
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Disposition")).toContain("promo-42_Arete.zip");
    const zip = await JSZip.loadAsync(await r.arrayBuffer());
    expect(Object.keys(zip.files).sort()).toEqual(["cover.png", "order.json", "track.wav"]);
    expect(new Uint8Array(await zip.file("cover.png")!.async("uint8array"))).toEqual(cover);
    expect(new Uint8Array(await zip.file("track.wav")!.async("uint8array"))).toEqual(track);
    const json = JSON.parse(await zip.file("order.json")!.async("string"));
    expect(json).toMatchObject({
      order_id: 42,
      artist: "Areté",
      title: "против нас",
      tag: "OUT NOW",
      artist_below: true,
      snippets: [{ start: "0:51", end: "1:07" }],
      cover_file: "cover.png",
      track_file: "track.wav",
      telegram_user: { id: 555, username: "arete" }
    });
  });

  it("502 если файла нет в хранилище", async () => {
    admin(ORDER);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 404 })));
    const { GET } = await import("@/app/api/admin/promo/orders/[orderId]/bundle/route");
    const r = await GET(new NextRequest("http://localhost/api/admin/promo/orders/42/bundle"), params);
    expect(r.status).toBe(502);
  });
});

describe("подписанная ссылка на архив промо", () => {
  it("разрешена для архива заказа и только для него", async () => {
    process.env.TELEGRAM_BOT_TOKEN = "test-token";
    const { createAdminDownloadPath, verifyAdminDownloadUrl } = await import("@/lib/admin-download-token");
    const path = createAdminDownloadPath("/api/admin/promo/orders/42/bundle");
    expect(path).toMatch(/^\/api\/admin\/promo\/orders\/42\/bundle\?dl=/);
    expect(verifyAdminDownloadUrl(`http://localhost${path}`)).toBe(true);
    expect(createAdminDownloadPath("/api/admin/promo/orders/42/status")).toBeNull();
    expect(createAdminDownloadPath("/api/admin/promo/settings")).toBeNull();
  });
});

describe("POST /api/admin/promo/examples", () => {
  it("400 для видео не из нашего хранилища", async () => {
    admin(null);
    const { POST } = await import("@/app/api/admin/promo/examples/route");
    const r = await POST(
      new NextRequest("http://localhost/api/admin/promo/examples", {
        method: "POST",
        body: JSON.stringify({ video_url: "https://evil.example.com/a.mp4", style: "story", mood: "lyrical" })
      })
    );
    expect(r.status).toBe(400);
  });
});
