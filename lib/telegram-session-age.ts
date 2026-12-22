/** Столько сервер принимает подпись запуска Mini App (`auth_date`), дальше любой запрос получает 401. */
export const TELEGRAM_SESSION_MAX_AGE_SECONDS = 86400;

/** Время запуска из initData (секунды), либо `null`, если его там нет. */
export function telegramAuthDate(initData: string): number | null {
  const n = Number(new URLSearchParams(initData).get("auth_date"));
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function isTelegramSessionExpired(initData: string, nowMs: number): boolean {
  const authDate = telegramAuthDate(initData);
  return authDate != null && nowMs / 1000 - authDate > TELEGRAM_SESSION_MAX_AGE_SECONDS;
}
