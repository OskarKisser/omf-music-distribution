"use client";

import { getAdminApiAuthHeaders } from "@/lib/admin";
import type { TafRelease } from "@/lib/taf-releases";

export type TafReleasesResult = {
  rows: TafRelease[];
  /** Когда список последний раз пришёл из кабинета; null — ещё ни разу. */
  syncedAt: string | null;
  /** Кабинет не ответил: показан прежний список. */
  syncError: string | null;
};

/** Релизы OMF из кабинета TAF: сохранённый список или, с `refresh`, свежий. */
export async function fetchTafReleases(refresh = false): Promise<TafReleasesResult> {
  const authHeaders = await getAdminApiAuthHeaders();
  const res = await fetch("/api/admin/taf-releases", {
    method: refresh ? "POST" : "GET",
    credentials: "same-origin",
    headers: { Accept: "application/json", ...authHeaders },
    cache: "no-store"
  });
  const json = (await res.json().catch(() => null)) as (Partial<TafReleasesResult> & { ok?: boolean; error?: string }) | null;
  if (!res.ok || json?.ok !== true || !Array.isArray(json.rows)) {
    throw new Error(json?.error || "Не удалось загрузить релизы из TAF.");
  }
  return { rows: json.rows, syncedAt: json.syncedAt ?? null, syncError: json.syncError ?? null };
}
