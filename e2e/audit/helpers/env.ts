import type { Page, Request, Response } from "@playwright/test";

export const DEV_USER_ID = "1";
export const Q = `?devUserId=${DEV_USER_ID}`;

/** Заглушка Telegram WebApp: тёмная тема, без initData (авторизация — dev-заголовок). */
export async function mockTelegramEnv(page: Page, opts: { colorScheme?: "dark" | "light" } = {}) {
  await page.addInitScript((scheme) => {
    const noop = () => {};
    const button = { show: noop, hide: noop, onClick: noop, offClick: noop, setText: noop, setParams: noop, enable: noop, disable: noop, showProgress: noop, hideProgress: noop, isVisible: false };
    (window as unknown as { Telegram: unknown }).Telegram = {
      WebApp: {
        initData: "",
        initDataUnsafe: {},
        version: "8.0",
        platform: "ios",
        colorScheme: scheme,
        themeParams: { bg_color: "#111111", text_color: "#ffffff" },
        isExpanded: true,
        viewportHeight: 844,
        viewportStableHeight: 844,
        safeAreaInset: { top: 0, bottom: 0, left: 0, right: 0 },
        contentSafeAreaInset: { top: 0, bottom: 0, left: 0, right: 0 },
        ready: noop, expand: noop, close: noop,
        onEvent: noop, offEvent: noop, sendData: noop,
        setHeaderColor: noop, setBackgroundColor: noop, setBottomBarColor: noop,
        enableClosingConfirmation: noop, disableClosingConfirmation: noop,
        disableVerticalSwipes: noop, enableVerticalSwipes: noop, requestFullscreen: noop,
        openLink: noop, openTelegramLink: noop, showAlert: (_m: string, cb?: () => void) => cb?.(),
        showConfirm: (_m: string, cb?: (ok: boolean) => void) => cb?.(true), showPopup: noop,
        BackButton: { ...button }, MainButton: { ...button }, SecondaryButton: { ...button },
        SettingsButton: { ...button },
        HapticFeedback: { impactOccurred: noop, notificationOccurred: noop, selectionChanged: noop },
        CloudStorage: { getItem: (_k: string, cb: (e: null, v: string) => void) => cb(null, ""), setItem: noop },
        isVersionAtLeast: () => true
      }
    };
  }, opts.colorScheme ?? "dark");
}

export type Issue = { kind: "console" | "pageerror" | "http"; text: string };

/** Собирает ошибки консоли, необработанные исключения и ответы 4xx/5xx нашего сервера. */
export function collectIssues(page: Page): Issue[] {
  const issues: Issue[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") issues.push({ kind: "console", text: m.text().slice(0, 300) });
  });
  page.on("pageerror", (e) => issues.push({ kind: "pageerror", text: String(e.message).slice(0, 300) }));
  page.on("response", (r: Response) => {
    const req: Request = r.request();
    const u = new URL(r.url());
    if (r.status() >= 400 && (u.port === "3100" || u.port === "3101" || u.hostname === "localhost")) {
      issues.push({ kind: "http", text: `${req.method()} ${u.pathname} → ${r.status()}` });
    }
  });
  return issues;
}

/** Ничего не пишем в бэкенд, если тест сам не подменил маршрут. */
export async function blockWrites(page: Page) {
  await page.route("**/*", async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const ours = u.pathname.startsWith("/api/") || u.pathname.startsWith("/rest/") || u.pathname.startsWith("/storage/");
    if (ours && !["GET", "HEAD", "OPTIONS"].includes(req.method())) {
      await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ ok: false, error: "audit: write blocked" }) });
      return;
    }
    await route.fallback();
  });
}
