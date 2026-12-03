/**
 * Заказ «Промо-сторис»: правила формы и формат order.json, по которому владелец
 * лейбла рендерит ролики скриптом. Чистые функции, без обращения к базе.
 */

export const PROMO_STYLES = ["story", "card"] as const;
export const PROMO_MOODS = ["energetic", "lyrical"] as const;
export const PROMO_TAG_KINDS = ["out_now", "date", "none"] as const;
export const PROMO_STATUSES = ["draft", "awaiting_payment", "in_progress", "ready", "cancelled"] as const;

export type PromoStyle = (typeof PROMO_STYLES)[number];
export type PromoMood = (typeof PROMO_MOODS)[number];
export type PromoTagKind = (typeof PROMO_TAG_KINDS)[number];
export type PromoStatus = (typeof PROMO_STATUSES)[number];

export const PROMO_STATUS_LABEL: Record<PromoStatus, string> = {
  draft: "Черновик",
  awaiting_payment: "Ожидает оплаты",
  in_progress: "Оплачен / в работе",
  ready: "Готов",
  cancelled: "Отменён"
};

export const PROMO_LIMITS = {
  minSnippets: 1,
  maxSnippets: 3,
  minSnippetSec: 10,
  maxSnippetSec: 30,
  maxArtist: 60,
  maxTitle: 80,
  maxComment: 300,
  minCoverPx: 1500,
  maxCoverBytes: 40 * 1024 * 1024,
  maxTrackBytes: 160 * 1024 * 1024
} as const;

/** Типы, которые принимаем при загрузке. Файл хранится как есть, без конвертации. */
export const PROMO_COVER_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png"
};
export const PROMO_TRACK_TYPES: Record<string, string> = {
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/wave": "wav",
  "audio/vnd.wave": "wav",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3"
};

export type PromoFileKind = "cover" | "track";

/** Расширение файла для хранения и для имён в архиве (`cover.jpg`, `track.wav`). */
export function promoFileExt(kind: PromoFileKind, mime: string): string | null {
  const table = kind === "cover" ? PROMO_COVER_TYPES : PROMO_TRACK_TYPES;
  return table[mime.trim().toLowerCase()] ?? null;
}

/** Путь в Blob до случайного суффикса: `promo/<id>/cover.jpg`. Суффикс добавляет Blob. */
export function promoUploadPathname(orderId: number, kind: PromoFileKind, ext: string): string {
  return `promo/${orderId}/${kind}.${ext}`;
}

/** Проверка, что адрес из Blob относится к этому заказу и файлу (суффикс Blob: `cover-AbC123.jpg`). */
export function isPromoUploadPathname(pathname: string, orderId: number, kind: PromoFileKind): boolean {
  const clean = pathname.replace(/^\/+/, "");
  const re = new RegExp(`^promo/${orderId}/${kind}(-[A-Za-z0-9]+)?\\.(jpg|png|wav|mp3)$`);
  return re.test(clean);
}

/** «1:07» → 67. Секунды строго двумя цифрами, минуты 0–59. Иначе null. */
export function parseMinSec(raw: string): number | null {
  const m = /^\s*(\d{1,2}):([0-5]\d)\s*$/.exec(raw);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

/** 67 → «1:07». */
export function formatMinSec(totalSec: number): string {
  const s = Math.max(0, Math.trunc(totalSec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export type PromoSnippet = { startSec: number; endSec: number };

/**
 * Ошибка отрезка для показа под полями или null.
 * Длительность трека неизвестна (ещё грузится) → проверку «конец ≤ длительности» пропускаем.
 */
export function snippetError(s: PromoSnippet, trackDurationSec: number | null): string | null {
  if (!Number.isFinite(s.startSec) || !Number.isFinite(s.endSec)) return "Укажите начало и конец в формате м:сс.";
  if (s.endSec <= s.startSec) return "Конец должен быть позже начала.";
  const len = s.endSec - s.startSec;
  if (len < PROMO_LIMITS.minSnippetSec) return `Отрезок короче ${PROMO_LIMITS.minSnippetSec} сек.`;
  if (len > PROMO_LIMITS.maxSnippetSec) return `Отрезок длиннее ${PROMO_LIMITS.maxSnippetSec} сек.`;
  if (trackDurationSec != null && s.endSec > Math.floor(trackDurationSec)) {
    return `Конец позже окончания трека (${formatMinSec(trackDurationSec)}).`;
  }
  return null;
}

/** «12.12»: день 01–31, месяц 01–12. */
export function isValidTagDate(raw: string): boolean {
  const m = /^(\d{2})\.(\d{2})$/.exec(raw);
  if (!m) return false;
  const d = Number(m[1]);
  const mo = Number(m[2]);
  return d >= 1 && d <= 31 && mo >= 1 && mo <= 12;
}

/** Подпись в ролике: «OUT NOW», «OUT 12.12» или пусто. */
export function promoTagText(kind: PromoTagKind | null, date: string | null): string {
  if (kind === "out_now") return "OUT NOW";
  if (kind === "date" && date) return `OUT ${date}`;
  return "";
}

/** Строка promo_orders в том виде, в каком её читает сервер. */
export type PromoOrderRow = {
  id: number;
  status: PromoStatus;
  telegram_id: number | string | null;
  telegram_username: string | null;
  user_uuid: string | null;
  style: PromoStyle | null;
  mood: PromoMood | null;
  artist: string | null;
  title: string | null;
  tag_kind: PromoTagKind | null;
  tag_date: string | null;
  artist_below: boolean | null;
  comment: string | null;
  cover_url: string | null;
  cover_mime: string | null;
  cover_width: number | null;
  cover_height: number | null;
  track_url: string | null;
  track_mime: string | null;
  track_duration_sec: number | string | null;
};

export type PromoSnippetRow = { idx: number; start_sec: number; end_sec: number };

/**
 * Что мешает оформить заказ. Пустой список — можно оформлять.
 * Порядок совпадает с шагами формы, чтобы первая ошибка вела на нужный шаг.
 */
export function promoOrderProblems(order: PromoOrderRow, snippets: PromoSnippetRow[]): string[] {
  const out: string[] = [];
  if (!order.style) out.push("Выберите стиль.");
  if (!order.mood) out.push("Выберите настроение.");
  if (!order.cover_url) out.push("Загрузите обложку.");
  else if (
    order.cover_width != null &&
    order.cover_height != null &&
    (order.cover_width !== order.cover_height || order.cover_width < PROMO_LIMITS.minCoverPx)
  ) {
    out.push(`Обложка должна быть квадратной, от ${PROMO_LIMITS.minCoverPx}×${PROMO_LIMITS.minCoverPx}.`);
  }
  if (!order.track_url) out.push("Загрузите трек.");
  if (!order.artist?.trim()) out.push("Укажите ник артиста.");
  if (!order.title?.trim()) out.push("Укажите название трека.");
  if (!order.tag_kind) out.push("Выберите подпись.");
  else if (order.tag_kind === "date" && !isValidTagDate(order.tag_date ?? "")) {
    out.push("Укажите дату релиза в формате ДД.ММ.");
  }
  if (order.artist_below == null) out.push("Выберите порядок ника и названия.");
  if (snippets.length < PROMO_LIMITS.minSnippets) out.push("Добавьте хотя бы один отрезок.");
  if (snippets.length > PROMO_LIMITS.maxSnippets) out.push(`Не больше ${PROMO_LIMITS.maxSnippets} отрезков.`);
  const duration = order.track_duration_sec == null ? null : Number(order.track_duration_sec);
  for (const s of [...snippets].sort((a, b) => a.idx - b.idx)) {
    const err = snippetError({ startSec: s.start_sec, endSec: s.end_sec }, duration);
    if (err) out.push(`Отрезок ${s.idx + 1}: ${err}`);
  }
  if ((order.comment ?? "").length > PROMO_LIMITS.maxComment) {
    out.push(`Комментарий длиннее ${PROMO_LIMITS.maxComment} символов.`);
  }
  return out;
}

export type PromoOrderJson = {
  order_id: number;
  style: PromoStyle;
  mood: PromoMood;
  artist: string;
  title: string;
  tag: string;
  artist_below: boolean;
  snippets: Array<{ start: string; end: string }>;
  comment: string;
  cover_file: string;
  track_file: string;
  telegram_user: { id: number; username: string };
};

/** order.json для архива заказа. Тексты не трогаем: ни trim регистра, ни нормализации. */
export function buildPromoOrderJson(order: PromoOrderRow, snippets: PromoSnippetRow[]): PromoOrderJson {
  const coverExt = order.cover_mime ? promoFileExt("cover", order.cover_mime) : null;
  const trackExt = order.track_mime ? promoFileExt("track", order.track_mime) : null;
  return {
    order_id: order.id,
    style: order.style ?? "story",
    mood: order.mood ?? "lyrical",
    artist: order.artist ?? "",
    title: order.title ?? "",
    tag: promoTagText(order.tag_kind, order.tag_date),
    artist_below: order.artist_below === true,
    snippets: [...snippets]
      .sort((a, b) => a.idx - b.idx)
      .map((s) => ({ start: formatMinSec(s.start_sec), end: formatMinSec(s.end_sec) })),
    comment: order.comment ?? "",
    cover_file: `cover.${coverExt ?? "jpg"}`,
    track_file: `track.${trackExt ?? "wav"}`,
    telegram_user: {
      id: order.telegram_id == null ? 0 : Number(order.telegram_id),
      username: order.telegram_username ?? ""
    }
  };
}

/** Итоговая цена: за ролик умножаем на число отрезков. */
export function promoOrderPrice(priceRub: number, mode: "per_video" | "per_order", snippetCount: number): number {
  return mode === "per_video" ? priceRub * Math.max(1, snippetCount) : priceRub;
}

export type PromoAdminAction = "paid" | "cancel";

/**
 * Куда переводит заказ действие админа, или null, если из текущего статуса так нельзя.
 * «Оплачено» — только из ожидания оплаты; «Отменить» — пока ролики не готовы.
 */
export function promoNextStatus(current: PromoStatus, action: PromoAdminAction): PromoStatus | null {
  if (action === "paid") return current === "awaiting_payment" ? "in_progress" : null;
  if (action === "cancel") return current === "awaiting_payment" || current === "in_progress" ? "cancelled" : null;
  return null;
}

export type PromoResultVariant = "full" | "light";

/**
 * Готовые ролики. Лёгкую версию бот отправляет ссылкой, а Telegram скачивает по ссылке
 * не больше 20 МБ, поэтому у неё свой лимит.
 */
export const PROMO_RESULT_LIMITS = { full: 500 * 1024 * 1024, light: 20 * 1024 * 1024 } as const;

/** Через сколько дней после «Готов» или «Отменён» удаляем файлы заказа. */
export const PROMO_KEEP_FILES_DAYS = 30;

export function promoResultPathname(orderId: number, snippetIdx: number, variant: PromoResultVariant): string {
  return `promo/${orderId}/result-${snippetIdx}-${variant}.mp4`;
}

export function isPromoResultPathname(
  pathname: string,
  orderId: number,
  snippetIdx: number,
  variant: PromoResultVariant
): boolean {
  const clean = pathname.replace(/^\/+/, "");
  return new RegExp(`^promo/${orderId}/result-${snippetIdx}-${variant}(-[A-Za-z0-9]+)?\\.mp4$`).test(clean);
}

/** Для каждого отрезка загружены обе версии — можно отмечать «Готов». */
export function promoResultsComplete(
  snippets: Array<Pick<PromoSnippetRow, "idx">>,
  results: Array<{ snippet_idx: number; variant: PromoResultVariant }>
): boolean {
  if (!snippets.length) return false;
  return snippets.every(
    (s) =>
      results.some((r) => r.snippet_idx === s.idx && r.variant === "full") &&
      results.some((r) => r.snippet_idx === s.idx && r.variant === "light")
  );
}
