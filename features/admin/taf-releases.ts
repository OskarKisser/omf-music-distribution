"use client";

import { getAdminApiAuthHeaders } from "@/lib/admin";
import type { TafRelease } from "@/lib/taf-releases";

/** Релизы OMF из кабинета TAF (экран «Релизы в TAF»). */
export async function fetchTafReleases(): Promise<TafRelease[]> {
  const authHeaders = await getAdminApiAuthHeaders();
  const res = await fetch("/api/admin/taf-releases", {
    method: "GET",
    credentials: "same-origin",
    headers: { Accept: "application/json", ...authHeaders },
    cache: "no-store"
  });
  const json = (await res.json().catch(() => null)) as { ok?: boolean; rows?: TafRelease[]; error?: string } | null;
  if (!res.ok || json?.ok !== true || !Array.isArray(json.rows)) {
    throw new Error(json?.error || "Не удалось загрузить релизы из TAF.");
  }
  return json.rows;
}
