import { getAdminApiAuthHeaders } from "@/lib/admin";
import type { AdminStatsResponse } from "@/types/admin";

export async function fetchAdminStats(): Promise<AdminStatsResponse> {
  const headers = new Headers({ Accept: "application/json", ...(await getAdminApiAuthHeaders()) });

  const res = await fetch("/api/admin/stats", {
    method: "GET",
    credentials: "same-origin",
    headers,
    cache: "no-store"
  });

  const json: unknown = await res.json();

  if (!res.ok) {
    const err =
      typeof json === "object" && json !== null && "error" in json && typeof (json as { error: unknown }).error === "string"
        ? (json as { error: string }).error
        : "Не удалось загрузить статистику. Попробуйте обновить страницу.";
    throw new Error(err);
  }

  const body = json as AdminStatsResponse;
  if (body.ok !== true) {
    throw new Error("Не удалось загрузить статистику. Попробуйте обновить страницу.");
  }

  return body;
}
