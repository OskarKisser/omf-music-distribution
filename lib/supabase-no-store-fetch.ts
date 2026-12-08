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

export const supabaseNoStoreFetch: typeof fetch = (input, init) => {
  if (urlOf(input).includes("/storage/v1/")) {
    return fetch(input, { ...init, cache: "no-store" });
  }
  const timeout = AbortSignal.timeout(REST_TIMEOUT_MS);
  const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  return fetch(input, { ...init, cache: "no-store", signal });
};
