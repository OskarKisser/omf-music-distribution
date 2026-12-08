import { afterEach, describe, expect, it, vi } from "vitest";
import { supabaseNoStoreFetch } from "../lib/supabase-no-store-fetch";

afterEach(() => vi.unstubAllGlobals());

describe("supabaseNoStoreFetch", () => {
  it("REST — с no-store и сигналом таймаута", async () => {
    const f = vi.fn(async (_i: unknown, _init?: RequestInit) => new Response("[]"));
    vi.stubGlobal("fetch", f);
    await supabaseNoStoreFetch("https://abc.supabase.co/rest/v1/releases");
    const init = f.mock.calls[0][1] as RequestInit;
    expect(init.cache).toBe("no-store");
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });
  it("Storage — без таймаута, сигнал вызывающего сохраняется", async () => {
    const f = vi.fn(async (_i: unknown, _init?: RequestInit) => new Response("x"));
    vi.stubGlobal("fetch", f);
    const ac = new AbortController();
    await supabaseNoStoreFetch("https://abc.supabase.co/storage/v1/object/artwork/a", { signal: ac.signal });
    expect((f.mock.calls[0][1] as RequestInit).signal).toBe(ac.signal);
  });
});

describe("supabaseNoStoreFetch: повторы", () => {
  it("первая сетевая ошибка — обычная (postgrest-js повторит), на повторе — AbortError", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed"); }));
    await expect(supabaseNoStoreFetch("https://abc.supabase.co/rest/v1/x")).rejects.toMatchObject({ name: "TypeError" });
    await expect(
      supabaseNoStoreFetch("https://abc.supabase.co/rest/v1/x", { headers: { "X-Retry-Count": "1" } })
    ).rejects.toMatchObject({ name: "AbortError" });
  });
});
