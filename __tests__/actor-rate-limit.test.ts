import { describe, expect, it, vi } from "vitest";

vi.mock("../lib/supabase-admin", () => ({ createSupabaseAdmin: () => null }));

import { rejectIfTooMany } from "../lib/api/actor-rate-limit";

describe("rejectIfTooMany", () => {
  it("после лимита отвечает 429, другого пользователя не задевает", async () => {
    const one = { kind: "telegram", telegramUserId: 1 } as const;
    for (let i = 0; i < 10; i += 1) expect(await rejectIfTooMany(one, "feedback")).toBeNull();
    const res = await rejectIfTooMany(one, "feedback");
    expect(res?.status).toBe(429);
    expect(res?.headers.get("Retry-After")).toBe("3600");
    expect(await rejectIfTooMany({ kind: "telegram", telegramUserId: 2 }, "feedback")).toBeNull();
    expect(await rejectIfTooMany(one, "submit")).toBeNull();
  });
});
