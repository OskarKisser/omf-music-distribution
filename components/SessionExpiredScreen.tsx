"use client";

import { useCallback, useEffect, useState } from "react";
import { getTelegramInitDataForApiHeader, getTelegramWebApp } from "@/lib/telegram";
import { isTelegramSessionExpired } from "@/lib/telegram-session-age";
import { useRefreshOnReturn } from "@/lib/hooks/useRefreshOnReturn";

const CHECK_EVERY_MS = 60_000;

/** Время сервера: часы на телефоне могут спешить, и экран закрыл бы рабочее приложение. */
async function serverNowMs(): Promise<number | null> {
  try {
    const res = await fetch("/api/health", { method: "HEAD", cache: "no-store" });
    const ms = Date.parse(res.headers.get("date") ?? "");
    return Number.isFinite(ms) ? ms : null;
  } catch {
    return null;
  }
}

/**
 * Telegram держит свёрнутое приложение живым сутками, а подпись запуска действует 24 часа.
 * Дальше все запросы падают с 401, поэтому вместо ошибок на каждом экране просим открыть заново.
 */
export function SessionExpiredScreen() {
  const [expired, setExpired] = useState(false);

  const check = useCallback(async () => {
    const initData = getTelegramInitDataForApiHeader();
    if (!isTelegramSessionExpired(initData, Date.now())) return;
    const now = await serverNowMs();
    if (now != null && isTelegramSessionExpired(initData, now)) setExpired(true);
  }, []);

  useEffect(() => {
    if (expired) return;
    void check();
    const id = window.setInterval(() => void check(), CHECK_EVERY_MS);
    return () => window.clearInterval(id);
  }, [check, expired]);
  useRefreshOnReturn(() => void check());

  if (!expired) return null;

  const webApp = getTelegramWebApp();
  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="session-expired-title"
      aria-describedby="session-expired-text"
      className="fixed inset-0 z-[300] flex flex-col items-center justify-center gap-6 bg-background px-6 text-center"
    >
      <div className="max-w-sm space-y-3">
        <h1 id="session-expired-title" className="text-[24px] font-bold text-omf-ink">
          Открой приложение заново
        </h1>
        <p id="session-expired-text" className="text-[15px] leading-relaxed text-omf-graphite">
          Оно было открыто больше суток, и Telegram завершил вход. Закрой окно и открой приложение из чата с ботом.
          Черновик сохранён.
        </p>
      </div>
      {webApp?.close ? (
        <button
          type="button"
          autoFocus
          className="omf-btn-primary w-full max-w-sm"
          onClick={() => {
            webApp.disableClosingConfirmation?.();
            webApp.close?.();
          }}
        >
          Закрыть
        </button>
      ) : null}
    </div>
  );
}
