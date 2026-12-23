import { describe, expect, it } from "vitest";
import { isTelegramSessionExpired } from "../lib/telegram-session-age";

const START = 1_760_000_000;
const init = `query_id=A&auth_date=${START}&hash=x`;

describe("isTelegramSessionExpired", () => {
  it("сутки после запуска сессия жива, дальше — нет", () => {
    expect(isTelegramSessionExpired(init, (START + 86_400) * 1000)).toBe(false);
    expect(isTelegramSessionExpired(init, (START + 86_401) * 1000)).toBe(true);
  });

  it("без auth_date ничего не решает", () => {
    expect(isTelegramSessionExpired("", Date.now())).toBe(false);
    expect(isTelegramSessionExpired("query_id=A&auth_date=abc", Date.now())).toBe(false);
  });
});
