"use client";

import { useEffect } from "react";
import { applyTelegramChromeColors, getTelegramWebApp } from "@/lib/telegram";

export const THEME_STORAGE_KEY = "omf:theme";
const POLL_MS = 250;
const POLL_MAX = 40;

type Theme = "light" | "dark";

/** Тёмная — по умолчанию; светлая только если Telegram прямо сказал colorScheme = light. */
function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  if (root.dataset.theme !== theme) root.dataset.theme = theme;
  try {
    sessionStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    /* приватный режим */
  }
  const bg = getComputedStyle(root).getPropertyValue("--omf-bg").trim();
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", bg));
  applyTelegramChromeColors();
}

/**
 * Синхронизация с темой Telegram: `colorScheme` → html[data-theme], цвета шапки/фона клиента → наш фон.
 * Переключение темы в Telegram (событие themeChanged) перекрашивает приложение без перезагрузки.
 * Первый кадр красит инлайн-скрипт из layout (по `tgWebAppThemeParams` в адресе), здесь — уточняем.
 */
export function TelegramThemeSync() {
  useEffect(() => {
    let timer: number | undefined;
    let tries = 0;
    let detach: (() => void) | undefined;

    const attach = () => {
      const webApp = getTelegramWebApp();
      if (!webApp) {
        if (++tries < POLL_MAX) timer = window.setTimeout(attach, POLL_MS);
        return;
      }
      const sync = () => applyTheme(webApp.colorScheme === "light" ? "light" : "dark");
      sync();
      webApp.onEvent?.("themeChanged", sync);
      detach = () => webApp.offEvent?.("themeChanged", sync);
    };

    attach();
    return () => {
      window.clearTimeout(timer);
      detach?.();
    };
  }, []);

  return null;
}

/**
 * Инлайн до гидрации: без него в светлом Telegram первый кадр мигает тёмным.
 * Источник — `tgWebAppThemeParams` в hash (Telegram кладёт его при открытии) или тема прошлого экрана.
 */
export const THEME_BOOT_SCRIPT = `(function(){try{var d=document.documentElement,t=null,m=location.hash.match(/tgWebAppThemeParams=([^&]+)/);if(m){var p=JSON.parse(decodeURIComponent(m[1])),b=p&&p.bg_color;if(b&&b.length===7){var n=parseInt(b.slice(1),16);t=(0.299*(n>>16)+0.587*((n>>8)&255)+0.114*(n&255))>160?"light":"dark";}}if(!t)t=sessionStorage.getItem("${THEME_STORAGE_KEY}");if(t==="light")d.dataset.theme="light";}catch(e){}})();`;
