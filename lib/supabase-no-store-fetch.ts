/**
 * fetch для серверных Supabase-клиентов без Data Cache Next.js.
 * В Next 14 `fetch` в Route Handler кэшируется по умолчанию (даже с `dynamic = "force-dynamic"`),
 * а Data Cache на Vercel переживает деплои: GET с одинаковым URL отдавал вчерашние строки
 * (очередь модерации показывала давно принятый релиз и не видела новый).
 *
 * Запросы к базе и auth обрываем через REST_TIMEOUT_MS: зависшая Supabase не должна держать функцию
 * до 300 с. Storage не трогаем — там бывают большие файлы (выгрузка WAV в архив).
 */
const REST_TIMEOUT_MS = 10_000;

function urlOf(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

/**
 * postgrest-js повторяет сетевую ошибку GET до 3 раз с паузами 1, 2 и 4 с: при недоступной базе
 * каждый запрос висел 7 с (releases/my — 14 с). Оставляем один повтор: ошибку на повторной попытке
 * отдаём как AbortError — такие postgrest-js не повторяет.
 */
const MAX_NETWORK_RETRIES = 1;

function retryCount(init: RequestInit | undefined): number {
  const raw = init?.headers ? new Headers(init.headers).get("X-Retry-Count") : null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function asAbort(e: unknown): Error {
  const err = new Error(`Supabase недоступна: ${e instanceof Error ? e.message : String(e)}`);
  err.name = "AbortError";
  return err;
}

export const supabaseNoStoreFetch: typeof fetch = async (input, init) => {
  if (urlOf(input).includes("/storage/v1/")) {
    return fetch(input, { ...init, cache: "no-store" });
  }
  const timeout = AbortSignal.timeout(REST_TIMEOUT_MS);
  const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  try {
    return await fetch(input, { ...init, cache: "no-store", signal });
  } catch (e) {
    if (retryCount(init) >= MAX_NETWORK_RETRIES) throw asAbort(e);
    throw e;
  }
};
