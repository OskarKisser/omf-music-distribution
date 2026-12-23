import { getAdminTelegramIdForUi, telegramIdsEqual } from "@/lib/admin";
import { getTelegramInitDataForApiHeader, getTelegramStartParam, getTelegramUserId } from "@/lib/telegram";
import { widgetDeepLinkPath } from "@/lib/widget-deeplink";

/**
 * Ссылка срабатывает один раз за запуск, потом «/» — это обычный список релизов. Пока переход не завершён,
 * главная может смонтироваться повторно, поэтому ответ не меняется, пока приложение не ушло с «/».
 */
let startPath: string | null = null;
let leftHome = false;

/** Приложение ушло с главной — ссылка запуска отработала. */
export function finishTelegramStartPath(): void {
  leftHome = true;
}

/** До загрузки скрипта Telegram id есть только в подписи запуска из адреса. Доступ к админке проверяет сервер. */
function launchUserId(): number | null {
  const known = getTelegramUserId();
  if (known !== null) return known;
  try {
    const user: unknown = JSON.parse(new URLSearchParams(getTelegramInitDataForApiHeader()).get("user") ?? "null");
    const id = Number((user as { id?: unknown } | null)?.id);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

/**
 * Экран из кнопки бота (`?startapp=…`) или `null`. Спрашивает только главная страница: раньше переход делал
 * ещё и TelegramBootstrap, главная успевала второй и вместо нужного экрана открывала список.
 */
export function takeTelegramStartPath(): string | null {
  if (leftHome) return null;
  if (startPath) return startPath;
  const startParam = getTelegramStartParam();
  if (!startParam) return null;
  const userId = launchUserId();
  const adminId = getAdminTelegramIdForUi();
  const isAdmin = adminId !== null && userId !== null && telegramIdsEqual(userId, adminId);
  startPath = startParam === "admin" && isAdmin ? "/admin" : widgetDeepLinkPath(startParam, isAdmin);
  return startPath;
}
