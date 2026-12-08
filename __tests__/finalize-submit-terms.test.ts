import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createSupabaseMock, type MockCall, type MockResult } from "./helpers/supabase-mock";

const requestPayment = vi.fn();
let dbMock = createSupabaseMock(() => ({ data: null, error: null }));

// after() вне Next недоступен: в тесте выполняем отложенную работу сразу.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (fn: () => unknown) => {
    void fn();
  }
}));
vi.mock("../lib/api/resolve-submit-actor", () => ({
  resolveReleaseActor: async () => ({ kind: "telegram", telegramUserId: 123 })
}));
vi.mock("../lib/supabase-admin", () => ({
  createSupabaseAdmin: () => dbMock.client
}));
vi.mock("../lib/release-ownership.server", () => ({
  isReleaseActorOwner: async () => true,
  numericUserIdForReleaseAiLogs: () => 123
}));
vi.mock("../lib/release-ai-moderation.server", () => ({
  runAiMetadataPrecheckForRelease: async () => ({ allow: true })
}));
vi.mock("../lib/admin-notify.server", () => ({ notifyAdminReleaseSubmitted: async () => {} }));
vi.mock("../lib/server/artist-notify", () => ({ notifyArtist: async () => true, artistTelegramId: () => null }));
vi.mock("../lib/widgets/service", () => ({ sendWidgetCard: async () => ({ ok: true, messageId: 1 }) }));
vi.mock("../lib/server/release-list-cache", () => ({ invalidateMyReleasesCache: async () => {} }));
vi.mock("../lib/server/payment-confirm", () => ({
  requestPaymentConfirmationOnSubmit: (...a: unknown[]) => requestPayment(...a)
}));

const ID = "11111111-1111-4111-8111-111111111111";
const CRID = "22222222-2222-4222-8222-222222222222";
let rpcCalls = 0;
const row = { id: ID, client_request_id: CRID, status: "pending", title: "Лето", artist_name: "Ваня" };

function post(body: Record<string, unknown>) {
  return new NextRequest("http://localhost/api/releases/finalize-submit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ releaseId: ID, clientRequestId: CRID, ...body })
  });
}

beforeEach(() => {
  requestPayment.mockReset();
  dbMock = createSupabaseMock((call: MockCall): MockResult => {
    if (call.table === "releases" && call.op === "update") {
      return { data: [{ ...row, ...(call.payload as object), status: "processing" }], error: null };
    }
    if (call.table === "tracks") return { data: null, error: null, count: 1 } as MockResult;
    return { data: row, error: null };
  });
  rpcCalls = 0;
  (dbMock.client as { rpc?: unknown }).rpc = async () => {
    rpcCalls += 1;
    return { data: [{ ...row, status: "processing" }], error: null };
  };
});

describe("finalize-submit: условия выпуска и оплата не блокируют отправку", () => {
  it("без поля (старая версия приложения) — релиз всё равно уходит, время согласия не пишем", async () => {
    const { POST } = await import("@/app/api/releases/finalize-submit/route");
    const res = await POST(post({}));
    expect(res.status).toBe(200);
    const updates = dbMock.calls.filter((c) => c.table === "releases" && c.op === "update");
    expect(updates.some((c) => "terms_accepted_at" in (c.payload as object))).toBe(false);
    expect(rpcCalls).toBe(1);
    expect(requestPayment).toHaveBeenCalledTimes(1);
  });

  it("сбой вопроса про оплату не ломает отправку", async () => {
    requestPayment.mockRejectedValueOnce(new Error("telegram down"));
    const { POST } = await import("@/app/api/releases/finalize-submit/route");
    const res = await POST(post({ termsAccepted: true }));
    expect(res.status).toBe(200);
  });

  it("с галочкой — пишем время согласия, отправляем и спрашиваем оплату", async () => {
    const { POST } = await import("@/app/api/releases/finalize-submit/route");
    const res = await POST(post({ termsAccepted: true }));
    expect(res.status).toBe(200);
    const updates = dbMock.calls.filter((c) => c.table === "releases" && c.op === "update");
    expect(updates[0].payload).toHaveProperty("terms_accepted_at");
    expect(rpcCalls).toBe(1);
    expect(requestPayment).toHaveBeenCalledTimes(1);
  });
});

describe("finalize-submit: только транзакционный путь", () => {
  it("ошибка RPC — ответ с ошибкой, без обхода через update", async () => {
    (dbMock.client as { rpc?: unknown }).rpc = async () => ({ data: null, error: { message: "boom", code: "XX000" } });
    const { POST } = await import("@/app/api/releases/finalize-submit/route");
    const res = await POST(post({ termsAccepted: true }));
    expect(res.status).toBe(500);
    const updates = dbMock.calls.filter((c) => c.table === "releases" && c.op === "update");
    expect(updates.some((c) => (c.payload as { status?: string }).status === "processing")).toBe(false);
  });
});
