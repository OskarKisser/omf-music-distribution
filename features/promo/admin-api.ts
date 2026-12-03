"use client";

import { getAdminApiAuthHeaders } from "@/lib/admin";
import type { PromoMood, PromoOrderJson, PromoSnippetRow, PromoStatus, PromoStyle } from "@/lib/promo/order";
import type { PromoExample, PromoOrder } from "@/features/promo/api";

export type AdminPromoOrder = PromoOrder & { promo_snippets?: PromoSnippetRow[] };
export type AdminPromoResult = {
  snippet_idx: number;
  variant: "full" | "light";
  url: string;
  bytes: number;
  uploaded_at: string;
  sent_at: string | null;
};
export type AdminPromoExample = PromoExample & { sort: number; is_active: boolean };
export type AdminPromoSettings = {
  is_enabled: boolean;
  price_rub: number;
  price_mode: "per_video" | "per_order";
  manager_username: string | null;
};

async function adminRequest<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const auth = await getAdminApiAuthHeaders();
  const res = await fetch(path, {
    method: init?.method ?? "GET",
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      Accept: "application/json",
      ...(init?.body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...auth
    },
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined
  });
  const json = (await res.json().catch(() => null)) as ({ ok?: boolean; error?: string } & T) | null;
  if (!res.ok || !json || json.ok !== true) {
    throw new Error(json?.error || `Ошибка ${res.status}`);
  }
  return json;
}

export async function fetchAdminPromoOrders(
  status: PromoStatus | null
): Promise<{ orders: AdminPromoOrder[]; counts: Partial<Record<PromoStatus, number>> }> {
  const q = status ? `?status=${status}` : "";
  return adminRequest(`/api/admin/promo/orders${q}`);
}

export async function fetchAdminPromoOrder(id: number): Promise<{
  order: AdminPromoOrder;
  snippets: PromoSnippetRow[];
  results: AdminPromoResult[];
  orderJson: PromoOrderJson;
}> {
  return adminRequest(`/api/admin/promo/orders/${id}`);
}

export async function setAdminPromoStatus(id: number, action: "paid" | "cancel"): Promise<{ notified: boolean }> {
  return adminRequest(`/api/admin/promo/orders/${id}/status`, { method: "POST", body: { action } });
}

export async function fetchAdminPromoSettings(): Promise<AdminPromoSettings> {
  return (await adminRequest<{ settings: AdminPromoSettings }>("/api/admin/promo/settings")).settings;
}

export async function saveAdminPromoSettings(
  patch: Partial<Omit<AdminPromoSettings, "manager_username"> & { manager_username: string }>
): Promise<AdminPromoSettings> {
  return (await adminRequest<{ settings: AdminPromoSettings }>("/api/admin/promo/settings", { method: "PUT", body: patch }))
    .settings;
}

export async function fetchAdminPromoExamples(): Promise<AdminPromoExample[]> {
  return (await adminRequest<{ examples: AdminPromoExample[] }>("/api/admin/promo/examples")).examples;
}

export async function patchAdminPromoExample(
  id: number,
  patch: Partial<{ style: PromoStyle; mood: PromoMood; sort: number; is_active: boolean }>
): Promise<AdminPromoExample> {
  return (await adminRequest<{ example: AdminPromoExample }>(`/api/admin/promo/examples/${id}`, { method: "PATCH", body: patch }))
    .example;
}

export async function deleteAdminPromoExample(id: number): Promise<void> {
  await adminRequest(`/api/admin/promo/examples/${id}`, { method: "DELETE" });
}

/** Загрузка видео примера (и обложки-постера) прямо в Blob, затем запись в галерею. */
export async function uploadAdminPromoExample(
  video: File,
  style: PromoStyle,
  mood: PromoMood,
  onProgress?: (percent: number) => void
): Promise<AdminPromoExample> {
  if (!/\.mp4$/i.test(video.name) && video.type !== "video/mp4") throw new Error("Нужен файл MP4.");
  const { upload } = await import("@vercel/blob/client");
  const auth = await getAdminApiAuthHeaders();
  const blob = await upload("promo/examples/video.mp4", video, {
    access: "public",
    handleUploadUrl: "/api/admin/promo/upload-token",
    clientPayload: JSON.stringify({ kind: "example_video" }),
    headers: auth,
    contentType: "video/mp4",
    multipart: video.size > 20 * 1024 * 1024,
    onUploadProgress: ({ percentage }) => onProgress?.(Math.min(99, Math.round(percentage)))
  });
  const r = await adminRequest<{ example: AdminPromoExample }>("/api/admin/promo/examples", {
    method: "POST",
    body: { video_url: blob.url, style, mood }
  });
  onProgress?.(100);
  return r.example;
}

/** Готовый ролик отрезка: прямо в Blob, затем запись в заказ. */
export async function uploadAdminPromoResult(
  orderId: number,
  snippetIdx: number,
  variant: "full" | "light",
  file: File,
  onProgress?: (percent: number) => void
): Promise<AdminPromoResult> {
  if (!/\.mp4$/i.test(file.name) && file.type !== "video/mp4") throw new Error("Нужен файл MP4.");
  if (variant === "light" && file.size > 20 * 1024 * 1024) {
    throw new Error("Лёгкая версия должна быть до 20 МБ: больше бот отправить не сможет.");
  }
  const { upload } = await import("@vercel/blob/client");
  const auth = await getAdminApiAuthHeaders();
  const blob = await upload(`promo/${orderId}/result-${snippetIdx}-${variant}.mp4`, file, {
    access: "public",
    handleUploadUrl: "/api/admin/promo/upload-token",
    clientPayload: JSON.stringify({ kind: "result", orderId, snippetIdx, variant }),
    headers: auth,
    contentType: "video/mp4",
    multipart: file.size > 20 * 1024 * 1024,
    onUploadProgress: ({ percentage }) => onProgress?.(Math.min(99, Math.round(percentage)))
  });
  const r = await adminRequest<{ result: AdminPromoResult }>(`/api/admin/promo/orders/${orderId}/results`, {
    method: "POST",
    body: { snippet_idx: snippetIdx, variant, url: blob.url }
  });
  onProgress?.(100);
  return r.result;
}

export async function markAdminPromoReady(
  orderId: number
): Promise<{ sent: number; total: number; notified: boolean }> {
  return adminRequest(`/api/admin/promo/orders/${orderId}/ready`, { method: "POST", body: {} });
}
