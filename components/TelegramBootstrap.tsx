"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { mutate } from "swr";
import {
  acquireTelegramClosingConfirmation,
  getTelegramStartParam,
  getTelegramWebApp,
  initTelegramWebApp,
  isTelegramClientShell,
  releaseTelegramClosingConfirmation
} from "@/lib/telegram";
import { releaseApiRequest } from "@/lib/api/release-client";
import { parseReferralStartParam } from "@/lib/referral";
import { finishTelegramStartPath } from "@/lib/start-path";
import { REFERRAL_SWR_KEY } from "@/lib/hooks/useReferral";

const REFERRAL_DONE_KEY = "omf:referral-attributed";
/** telegram-web-app.js подключается позже первого эффекта — ждём WebApp до ~10 с. */
const REFERRAL_POLL_MS = 250;
const REFERRAL_POLL_MAX = 40;

/**
 * Открыли по ссылке друга (`startapp=ref_…`) — просим сервер привязать приглашение.
 * Код сервер берёт сам из подписанного initData; здесь только решаем, стоит ли звать.
 * Флаг «готово» ставим после ответа, чтобы сбой сети не потерял приглашение.
 */
function attributeReferralOnce(): () => void {
  let timer: number | undefined;
  let tries = 0;

  const send = () => {
    void releaseApiRequest<{ ok: boolean; result: string }>("/api/referral/attribute", { method: "POST", body: {} })
      .then((res) => {
        try {
          sessionStorage.setItem(REFERRAL_DONE_KEY, "1");
        } catch {
          /* сервер идемпотентен */
        }
        // Экран-приветствие (ReferralWelcome) покажется сам, когда обновлённая сводка скажет, что скидка ждёт.
        if (res.result === "attributed") void mutate(REFERRAL_SWR_KEY);
      })
      .catch(() => {});
  };

  const tick = () => {
    if (getTelegramWebApp()) {
      if (parseReferralStartParam(getTelegramStartParam())) {
        try {
          if (sessionStorage.getItem(REFERRAL_DONE_KEY)) return;
        } catch {
          /* ignore */
        }
        send();
      }
      return;
    }
    if (++tries < REFERRAL_POLL_MAX) timer = window.setTimeout(tick, REFERRAL_POLL_MS);
  };

  tick();
  return () => window.clearTimeout(timer);
}

export function TelegramBootstrap() {
  const pathname = usePathname();

  useEffect(() => {
    if (pathname !== "/") finishTelegramStartPath();
  }, [pathname]);

  useEffect(() => {
    initTelegramWebApp();
    acquireTelegramClosingConfirmation();
    const stopReferral = attributeReferralOnce();
    return () => {
      stopReferral();
      releaseTelegramClosingConfirmation();
    };
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined" && "serviceWorker" in navigator) {
      if (!isTelegramClientShell()) {
        void navigator.serviceWorker
          .getRegistrations()
          .then((regs) => {
            for (const reg of regs) {
              void reg.unregister();
            }
          })
          .catch(() => {});
      } else {
        navigator.serviceWorker
          .register("/sw-audio.js")
          .then(() => {})
          .catch((err) => {
            console.error("[SW-AUDIO] registration failed", err);
          });
      }
    }
  }, []);

  return null;
}
