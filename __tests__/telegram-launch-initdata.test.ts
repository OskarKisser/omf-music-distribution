import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllGlobals());

describe("initData из адреса запуска (#tgWebAppData)", () => {
  it("пользователь известен до загрузки telegram-web-app.js и после смены адреса", async () => {
    const user = { id: 4242, first_name: "Ethan", username: "benn" };
    const initData = `query_id=AA&user=${encodeURIComponent(JSON.stringify(user))}&auth_date=1700000000&hash=abc`;
    const location = {
      hash: `#tgWebAppData=${encodeURIComponent(initData)}&tgWebAppVersion=8.0&tgWebAppPlatform=ios`,
      search: "",
      protocol: "https:"
    };
    vi.stubGlobal("window", { location });
    vi.stubGlobal("document", { cookie: "" });
    vi.stubGlobal("sessionStorage", { getItem: () => null, setItem: () => {} });

    const { getTelegramUserId, getTelegramInitDataForApiHeader } = await import("../lib/telegram");
    expect(getTelegramUserId()).toBe(4242);
    expect(getTelegramInitDataForApiHeader()).toBe(initData);

    // Клиентский переход потерял фрагмент — данные запуска остаются.
    location.hash = "";
    expect(getTelegramUserId()).toBe(4242);
  });
});
