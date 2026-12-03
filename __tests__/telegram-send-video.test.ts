import { describe, it, expect, vi, afterEach } from "vitest";

afterEach(() => vi.unstubAllGlobals());

describe("sendTelegramBotVideoFromUrl", () => {
  it("скачивает ролик и отправляет его файлом в sendVideo", async () => {
    process.env.TELEGRAM_BOT_TOKEN = "t";
    const bytes = new Uint8Array(1024).fill(7);
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith("https://blob")) return new Response(bytes, { status: 200 });
      const form = init?.body as FormData;
      expect(url).toBe("https://api.telegram.org/bott/sendVideo");
      expect(form.get("chat_id")).toBe("555");
      expect(form.get("caption")).toBe("Ролик 1 из 1");
      const file = form.get("video") as File;
      expect(file.name).toBe("promo-42-1.mp4");
      expect(new Uint8Array(await file.arrayBuffer())).toEqual(bytes);
      return Response.json({ ok: true, result: {} });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { sendTelegramBotVideoFromUrl } = await import("@/lib/telegram-bot.server");
    const r = await sendTelegramBotVideoFromUrl({
      chatId: "555",
      videoUrl: "https://blob.example/v.mp4",
      filename: "promo-42-1.mp4",
      caption: "Ролик 1 из 1"
    });
    expect(r).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("файла нет в хранилище — ошибка без запроса в Telegram", async () => {
    process.env.TELEGRAM_BOT_TOKEN = "t";
    const fetchMock = vi.fn(async () => new Response(null, { status: 404 }));
    vi.stubGlobal("fetch", fetchMock);
    const { sendTelegramBotVideoFromUrl } = await import("@/lib/telegram-bot.server");
    expect(await sendTelegramBotVideoFromUrl({ chatId: "1", videoUrl: "https://blob.example/x.mp4" })).toEqual({
      ok: false,
      error: "storage 404"
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
