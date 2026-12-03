import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createSupabaseMock, type MockCall, type MockResult } from "./helpers/supabase-mock";

const resolveReleaseActor = vi.fn();
const createSupabaseAdmin = vi.fn();
const head = vi.fn();
const del = vi.fn();

vi.mock("../lib/api/resolve-submit-actor", () => ({
  resolveReleaseActor: (...a: unknown[]) => resolveReleaseActor(...a)
}));
vi.mock("../lib/supabase-admin", () => ({
  createSupabaseAdmin: () => createSupabaseAdmin()
}));
vi.mock("../lib/api/with-telegram-auth", () => ({
  getTelegramAuthContextFromRequest: () => null
}));
vi.mock("@vercel/blob", () => ({
  head: (...a: unknown[]) => head(...a),
  del: (...a: unknown[]) => del(...a)
}));

const ORDER = {
  id: 7,
  status: "draft",
  telegram_id: "1",
  user_uuid: null,
  cover_url: null,
  track_url: null,
  track_duration_sec: 120
};

function mockDb(order: Record<string, unknown> | null) {
  const db = createSupabaseMock((call: MockCall): MockResult => {
    if (call.table === "promo_orders" && call.op === "select") return { data: order, error: null };
    if (call.table === "promo_orders" && call.op === "update") {
      return { data: { ...order, ...(call.payload as object) }, error: null };
    }
    if (call.table === "users") return { data: [], error: null };
    return { data: null, error: null };
  });
  createSupabaseAdmin.mockReturnValue(db.client);
  return db;
}

function post(body: unknown) {
  return new NextRequest("http://localhost/api/promo/orders/7/file", {
    method: "POST",
    body: JSON.stringify(body)
  });
}

function pngBytes(w: number, h: number): ArrayBuffer {
  const b = new Uint8Array(24);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const dv = new DataView(b.buffer);
  dv.setUint32(16, w);
  dv.setUint32(20, h);
  return b.buffer;
}

const COVER_URL = "https://s.public.blob.vercel-storage.com/promo/7/cover-Xy9.png";

describe("POST /api/promo/orders/:id/file", () => {
  beforeEach(() => {
    resolveReleaseActor.mockReset();
    createSupabaseAdmin.mockReset();
    head.mockReset();
    del.mockReset();
    vi.unstubAllGlobals();
    resolveReleaseActor.mockResolvedValue({ kind: "telegram", telegramUserId: 1 });
  });

  it("401 без сессии", async () => {
    resolveReleaseActor.mockResolvedValue(null);
    const { POST } = await import("@/app/api/promo/orders/[orderId]/file/route");
    const r = await POST(post({}), { params: Promise.resolve({ orderId: "7" }) });
    expect(r.status).toBe(401);
  });

  it("403 чужой заказ", async () => {
    mockDb({ ...ORDER, telegram_id: "2" });
    const { POST } = await import("@/app/api/promo/orders/[orderId]/file/route");
    const r = await POST(post({ kind: "cover", url: COVER_URL, filename: "c.png" }), { params: Promise.resolve({ orderId: "7" }) });
    expect(r.status).toBe(403);
  });

  it("409 после оформления", async () => {
    mockDb({ ...ORDER, status: "awaiting_payment" });
    const { POST } = await import("@/app/api/promo/orders/[orderId]/file/route");
    const r = await POST(post({ kind: "cover", url: COVER_URL, filename: "c.png" }), { params: Promise.resolve({ orderId: "7" }) });
    expect(r.status).toBe(409);
  });

  it("403 адрес не из хранилища Blob, head не вызываем", async () => {
    mockDb(ORDER);
    const { POST } = await import("@/app/api/promo/orders/[orderId]/file/route");
    const r = await POST(post({ kind: "cover", url: "http://169.254.169.254/promo/7/cover-a.png", filename: "c.png" }), {
      params: Promise.resolve({ orderId: "7" })
    });
    expect(r.status).toBe(403);
    expect(head).not.toHaveBeenCalled();
  });

  it("403 файл из другого заказа", async () => {
    mockDb(ORDER);
    head.mockResolvedValue({ url: COVER_URL, pathname: "promo/8/cover-Xy9.png", size: 10, contentType: "image/png" });
    const { POST } = await import("@/app/api/promo/orders/[orderId]/file/route");
    const r = await POST(post({ kind: "cover", url: COVER_URL, filename: "c.png" }), { params: Promise.resolve({ orderId: "7" }) });
    expect(r.status).toBe(403);
  });

  it("обложку не квадрат отклоняет и удаляет из хранилища", async () => {
    mockDb(ORDER);
    head.mockResolvedValue({ url: COVER_URL, pathname: "promo/7/cover-Xy9.png", size: 10, contentType: "image/png" });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(pngBytes(3000, 2000), { status: 206 })));
    const { POST } = await import("@/app/api/promo/orders/[orderId]/file/route");
    const r = await POST(post({ kind: "cover", url: COVER_URL, filename: "c.png" }), { params: Promise.resolve({ orderId: "7" }) });
    expect(r.status).toBe(400);
    expect((await r.json()).error).toMatch(/3000×2000/);
    expect(del).toHaveBeenCalledWith(COVER_URL);
  });

  it("квадратную обложку сохраняет с размером из байтов файла, а не от клиента", async () => {
    const db = mockDb({ ...ORDER, cover_url: "https://s.public.blob.vercel-storage.com/promo/7/cover-Old.jpg" });
    head.mockResolvedValue({ url: COVER_URL, pathname: "promo/7/cover-Xy9.png", size: 5_000_000, contentType: "image/png" });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(pngBytes(3000, 3000), { status: 206 })));
    const { POST } = await import("@/app/api/promo/orders/[orderId]/file/route");
    const r = await POST(post({ kind: "cover", url: COVER_URL, filename: "Обложка.png", width: 10, height: 10 }), {
      params: Promise.resolve({ orderId: "7" })
    });
    expect(r.status).toBe(200);
    const update = db.calls.find((c) => c.table === "promo_orders" && c.op === "update");
    expect(update?.payload).toMatchObject({
      cover_url: COVER_URL,
      cover_filename: "Обложка.png",
      cover_mime: "image/png",
      cover_bytes: 5_000_000,
      cover_width: 3000,
      cover_height: 3000
    });
    expect(del).toHaveBeenCalledWith("https://s.public.blob.vercel-storage.com/promo/7/cover-Old.jpg");
  });

  it("трек: тип из хранилища, длительность от клиента", async () => {
    const db = mockDb(ORDER);
    const url = "https://s.public.blob.vercel-storage.com/promo/7/track-Q1.wav";
    head.mockResolvedValue({ url, pathname: "promo/7/track-Q1.wav", size: 120_000_000, contentType: "audio/wav" });
    const { POST } = await import("@/app/api/promo/orders/[orderId]/file/route");
    const r = await POST(post({ kind: "track", url, filename: "mix.wav", durationSec: 201.333 }), {
      params: Promise.resolve({ orderId: "7" })
    });
    expect(r.status).toBe(200);
    const update = db.calls.find((c) => c.table === "promo_orders" && c.op === "update");
    expect(update?.payload).toMatchObject({ track_mime: "audio/wav", track_bytes: 120_000_000, track_duration_sec: 201.33 });
  });
});

describe("PATCH /api/promo/orders/:id", () => {
  beforeEach(() => {
    resolveReleaseActor.mockReset();
    createSupabaseAdmin.mockReset();
    resolveReleaseActor.mockResolvedValue({ kind: "telegram", telegramUserId: 1 });
  });

  function patch(body: unknown) {
    return new NextRequest("http://localhost/api/promo/orders/7", { method: "PATCH", body: JSON.stringify(body) });
  }

  it("сохраняет тексты как есть и заменяет отрезки", async () => {
    const db = mockDb(ORDER);
    const { PATCH } = await import("@/app/api/promo/orders/[orderId]/route");
    const r = await PATCH(
      patch({ artist: "Areté ", title: "против нас", tag_kind: "out_now", snippets: [{ startSec: 51, endSec: 67 }] }),
      { params: Promise.resolve({ orderId: "7" }) }
    );
    expect(r.status).toBe(200);
    const update = db.calls.find((c) => c.table === "promo_orders" && c.op === "update");
    expect(update?.payload).toMatchObject({ artist: "Areté ", title: "против нас", tag_date: null });
    expect(db.calls.some((c) => c.table === "promo_snippets" && c.op === "delete")).toBe(true);
    const ins = db.calls.find((c) => c.table === "promo_snippets" && c.op === "insert");
    expect(ins?.payload).toEqual([{ order_id: 7, idx: 0, start_sec: 51, end_sec: 67 }]);
  });

  it("400 отрезок за концом трека", async () => {
    mockDb(ORDER);
    const { PATCH } = await import("@/app/api/promo/orders/[orderId]/route");
    const r = await PATCH(patch({ snippets: [{ startSec: 110, endSec: 125 }] }), { params: Promise.resolve({ orderId: "7" }) });
    expect(r.status).toBe(400);
    expect((await r.json()).error).toMatch(/Отрезок 1: Конец позже окончания трека/);
  });

  it("409 если заказ оформили параллельно и база не дала тронуть отрезки", async () => {
    const db = createSupabaseMock((call: MockCall): MockResult => {
      if (call.table === "promo_orders" && call.op === "select") return { data: ORDER, error: null };
      if (call.table === "promo_orders" && call.op === "update") return { data: ORDER, error: null };
      if (call.table === "promo_snippets") return { data: null, error: { message: "not a draft", code: "23514" } };
      return { data: [], error: null };
    });
    createSupabaseAdmin.mockReturnValue(db.client);
    const { PATCH } = await import("@/app/api/promo/orders/[orderId]/route");
    const r = await PATCH(patch({ snippets: [{ startSec: 10, endSec: 25 }] }), { params: Promise.resolve({ orderId: "7" }) });
    expect(r.status).toBe(409);
  });

  it("400 лишнее поле", async () => {
    mockDb(ORDER);
    const { PATCH } = await import("@/app/api/promo/orders/[orderId]/route");
    const r = await PATCH(patch({ status: "ready" }), { params: Promise.resolve({ orderId: "7" }) });
    expect(r.status).toBe(400);
  });
});
