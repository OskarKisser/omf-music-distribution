import type { createSupabaseBrowser } from "./supabase";

/**
 * Клиент Supabase для браузера — отдельным чанком (~70 kB gzip), только когда он правда нужен:
 * веб-сессия, прямые запросы. В Mini App все данные идут через наш API, и раньше этот код
 * грузился на каждой странице впустую.
 */
export async function loadSupabaseBrowser(): Promise<ReturnType<typeof createSupabaseBrowser>> {
  const mod = await import("./supabase");
  return mod.createSupabaseBrowser();
}
