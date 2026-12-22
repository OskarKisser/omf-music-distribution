import { beforeEach, describe, expect, it, vi } from "vitest";

const insert = vi.fn(async (_row: Record<string, unknown>) => ({ error: null }));
const notifyAdminError = vi.fn(async (_s: string, _m: string) => {});
vi.mock("../lib/supabase-admin", () => ({
  createSupabaseAdmin: () => ({ from: () => ({ insert }), rpc: async () => ({ data: true, error: null }) })
}));
vi.mock("../lib/admin-notify.server", () => ({ notifyAdminError: (s: string, m: string) => notifyAdminError(s, m) }));

import { reportServerError } from "../lib/server/server-error-report";

beforeEach(() => vi.clearAllMocks());

describe("reportServerError", () => {
  it("пишет ошибку без query и сообщает один раз на серию одинаковых", async () => {
    const req = { path: "/api/x?dl=secret-token", method: "GET" };
    await reportServerError(new Error("boom"), req, "/api/x");
    await reportServerError(new Error("boom"), req, "/api/x");
    expect(insert).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(insert.mock.calls[0][0])).not.toContain("secret-token");
    expect(notifyAdminError).toHaveBeenCalledTimes(1);
    expect(notifyAdminError).toHaveBeenCalledWith("server GET /api/x", "boom");
  });

  it("сбой записи не бросает наружу", async () => {
    insert.mockRejectedValueOnce(new Error("db down"));
    await expect(reportServerError("другая", { path: "/y", method: "POST" }, "/y")).resolves.toBeUndefined();
  });
});
