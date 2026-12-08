import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ rpc: vi.fn(), adminAvailable: true }));
const rpc = state.rpc;
vi.mock("../lib/supabase-admin", () => ({
  createSupabaseAdmin: () => (state.adminAvailable ? { rpc: state.rpc } : null)
}));

import { clientIpFromRequest, rateLimitHit } from "../lib/server/rate-limit";

describe("rateLimitHit", () => {
  beforeEach(() => {
    rpc.mockReset();
    state.adminAvailable = true;
  });

  it("слушает ответ базы: false из rate_limit_hit — лимит превышен", async () => {
    rpc.mockResolvedValueOnce({ data: true, error: null }).mockResolvedValueOnce({ data: false, error: null });
    expect(await rateLimitHit("t:db", 60, 100)).toBe(true);
    expect(await rateLimitHit("t:db", 60, 100)).toBe(false);
    expect(rpc).toHaveBeenCalledWith("rate_limit_hit", { p_key: "t:db", p_window_seconds: 60, p_max: 100 });
  });

  it("без базы режет по счётчику в памяти", async () => {
    state.adminAvailable = false;
    const results = [];
    for (let i = 0; i < 4; i += 1) results.push(await rateLimitHit("t:mem", 600, 3));
    expect(results).toEqual([true, true, true, false]);
  });

  it("ошибка базы не роняет запрос, а память продолжает считать", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "boom" } });
    expect(await rateLimitHit("t:err", 600, 1)).toBe(true);
    expect(await rateLimitHit("t:err", 600, 1)).toBe(false);
  });
});

describe("clientIpFromRequest", () => {
  it("предпочитает x-real-ip, выставленный платформой", () => {
    const r = new Request("http://x", { headers: { "x-forwarded-for": "6.6.6.6", "x-real-ip": "1.2.3.4" } });
    expect(clientIpFromRequest(r)).toBe("1.2.3.4");
  });
  it("берёт первый адрес из x-forwarded-for", () => {
    const r = new Request("http://x", { headers: { "x-forwarded-for": "1.2.3.4, 10.0.0.1" } });
    expect(clientIpFromRequest(r)).toBe("1.2.3.4");
  });
  it("без заголовков — unknown", () => {
    expect(clientIpFromRequest(new Request("http://x"))).toBe("unknown");
  });
});
