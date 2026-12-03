import { releaseApiRequest } from "@/lib/api/release-client";
import { getTelegramApiAuthHeaders } from "@/lib/telegram";
import {
  PROMO_COVER_TYPES,
  PROMO_LIMITS,
  PROMO_TRACK_TYPES,
  promoUploadPathname,
  type PromoFileKind,
  type PromoMood,
  type PromoOrderRow,
  type PromoSnippetRow,
  type PromoStyle,
  type PromoTagKind
} from "@/lib/promo/order";

export type PromoExample = {
  id: number;
  video_url: string;
  poster_url: string | null;
  style: PromoStyle;
  mood: PromoMood;
};

export type PromoCatalog = {
  settings: {
    is_enabled: boolean;
    price_rub: number;
    price_mode: "per_video" | "per_order";
    manager_username: string | null;
  };
  examples: PromoExample[];
};

export type PromoOrder = PromoOrderRow & {
  cover_filename: string | null;
  cover_bytes?: number | null;
  track_filename: string | null;
  track_bytes?: number | null;
  price_rub: number | null;
  price_mode: "per_video" | "per_order" | null;
  created_at: string;
  submitted_at: string | null;
  ready_at?: string | null;
  files_purged_at?: string | null;
  promo_snippets?: PromoSnippetRow[];
  promo_results?: PromoResult[];
};

export type PromoResult = { snippet_idx: number; variant: "full" | "light"; url: string; bytes: number };

export type PromoPatch = Partial<{
  style: PromoStyle | null;
  mood: PromoMood | null;
  artist: string | null;
  title: string | null;
  tag_kind: PromoTagKind | null;
  tag_date: string | null;
  artist_below: boolean | null;
  comment: string;
  snippets: Array<{ startSec: number; endSec: number }>;
}>;

export async function fetchPromoCatalog(): Promise<PromoCatalog> {
  const r = await releaseApiRequest<{ ok: true } & PromoCatalog>("/api/promo/catalog");
  return { settings: r.settings, examples: r.examples };
}

export async function fetchMyPromoOrders(): Promise<{ draft: PromoOrder | null; orders: PromoOrder[] }> {
  const r = await releaseApiRequest<{ ok: true; draft: PromoOrder | null; orders: PromoOrder[] }>("/api/promo/orders");
  return { draft: r.draft, orders: r.orders };
}

/** Черновик заказа: существующий или новый. */
export async function startPromoOrder(): Promise<{ order: PromoOrder; snippets: PromoSnippetRow[] }> {
  const r = await releaseApiRequest<{ ok: true; order: PromoOrder; snippets: PromoSnippetRow[] }>("/api/promo/orders", {
    method: "POST",
    body: {}
  });
  return { order: r.order, snippets: r.snippets };
}

export async function patchPromoOrder(id: number, patch: PromoPatch): Promise<PromoOrder> {
  const r = await releaseApiRequest<{ ok: true; order: PromoOrder }>(`/api/promo/orders/${id}`, {
    method: "PATCH",
    body: patch
  });
  return r.order;
}

export async function submitPromoOrder(id: number): Promise<{ order: PromoOrder; managerUsername: string | null }> {
  const r = await releaseApiRequest<{ ok: true; order: PromoOrder; managerUsername?: string | null }>(
    `/api/promo/orders/${id}/submit`,
    { method: "POST", body: {} }
  );
  return { order: r.order, managerUsername: r.managerUsername ?? null };
}

/** Тип файла по MIME, а если браузер его не дал (бывает с wav в Telegram на iOS) — по расширению. */
export function detectPromoMime(kind: PromoFileKind, file: File): string | null {
  const table = kind === "cover" ? PROMO_COVER_TYPES : PROMO_TRACK_TYPES;
  const t = file.type.trim().toLowerCase();
  if (t && table[t]) return t === "audio/mp3" ? "audio/mpeg" : t === "audio/x-wav" || t === "audio/wave" || t === "audio/vnd.wave" ? "audio/wav" : t;
  const ext = file.name.split(".").pop()?.toLowerCase();
  if (kind === "cover") return ext === "jpg" || ext === "jpeg" ? "image/jpeg" : ext === "png" ? "image/png" : null;
  return ext === "wav" ? "audio/wav" : ext === "mp3" ? "audio/mpeg" : null;
}

/** Размер картинки в браузере (для подсказки до загрузки; сервер всё равно проверит сам). */
export function readLocalImageSize(file: File): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      resolve(null);
      URL.revokeObjectURL(url);
    };
    img.src = url;
  });
}

/** Длительность трека в секундах по метаданным, файл не декодируется целиком. */
export function readLocalAudioDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = document.createElement("audio");
    audio.preload = "metadata";
    const done = (v: number | null) => {
      resolve(v);
      URL.revokeObjectURL(url);
    };
    audio.onloadedmetadata = () => done(Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : null);
    audio.onerror = () => done(null);
    audio.src = url;
  });
}

/**
 * Загрузка обложки или трека прямо в хранилище (мимо нашей функции) и привязка к заказу.
 * Файл уходит как есть, без пережатия.
 */
export async function uploadPromoFile(
  orderId: number,
  kind: PromoFileKind,
  file: File,
  meta: { width?: number; height?: number; durationSec?: number },
  onProgress?: (percent: number) => void
): Promise<PromoOrder> {
  const mime = detectPromoMime(kind, file);
  if (!mime) throw new Error(kind === "cover" ? "Нужна обложка JPG или PNG." : "Нужен трек WAV или MP3.");
  const max = kind === "cover" ? PROMO_LIMITS.maxCoverBytes : PROMO_LIMITS.maxTrackBytes;
  if (file.size > max) throw new Error(`Файл больше ${Math.round(max / 1024 / 1024)} МБ.`);
  const ext = (kind === "cover" ? PROMO_COVER_TYPES : PROMO_TRACK_TYPES)[mime];

  const { upload } = await import("@vercel/blob/client");
  let url: string;
  try {
    const blob = await upload(promoUploadPathname(orderId, kind, ext), file, {
      access: "public",
      handleUploadUrl: "/api/promo/upload-token",
      clientPayload: JSON.stringify({ orderId, kind }),
      headers: getTelegramApiAuthHeaders(),
      contentType: mime,
      multipart: file.size > 20 * 1024 * 1024,
      onUploadProgress: ({ percentage }) => onProgress?.(Math.min(99, Math.max(0, Math.round(percentage))))
    });
    url = blob.url;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/unauthor|forbidden|доступ/i.test(msg)) throw new Error("Нет доступа к загрузке. Откройте приложение заново.");
    throw new Error(`Не получилось загрузить файл: ${msg}`);
  }

  const r = await releaseApiRequest<{ ok: true; order: PromoOrder }>(`/api/promo/orders/${orderId}/file`, {
    method: "POST",
    body: { kind, url, filename: file.name, ...meta }
  });
  onProgress?.(100);
  return r.order;
}
