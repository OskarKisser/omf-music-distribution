import type { ReleaseRecord, ReleaseTrackRow } from "@/repositories/releases.repo";

/** Строка очереди или истории: релиз + треки (GET moderation-queue / moderation-history). */
export type ModerationQueueApiRow = {
  release: ReleaseRecord;
  tracks: ReleaseTrackRow[];
};

export type AdminStatsResponse = {
  ok: true;
  /** Начатые, но не отправленные релизы (draft / pending), старше STUCK_AFTER_MIN минут. */
  stuck: AdminStuckRelease[];
};

export type AdminStuckRelease = {
  id: string;
  title: string;
  artist_name: string;
  status: "draft" | "pending";
  artwork_url: string | null;
  telegram_username: string | null;
  /** Есть Telegram id — бот может написать напоминание. */
  can_remind?: boolean;
  created_at: string;
  tracks_count: number;
};

/** Принятый релиз, которому ещё не добавили ссылку на пресейв. */
export type AdminAwaitingLinkRelease = {
  id: string;
  title: string;
  artist_name: string;
  artwork_url: string | null;
  telegram_username: string | null;
  upc: string | null;
  /** Желаемая дата выхода `YYYY-MM-DD`: сверить перед отправкой ссылки. */
  release_date: string | null;
  /** Когда приняли (лог), для старых релизов — дата создания. */
  accepted_at: string;
};

/** Принятый (отгруженный) релиз для каталога: GET /api/admin/catalog. */
export type AdminCatalogRelease = {
  id: string;
  title: string;
  artist_name: string;
  featuring: string[];
  release_type: "single" | "ep" | "album";
  genre: string | null;
  artwork_url: string | null;
  smart_link: string | null;
  upc: string | null;
  /** Когда приняли (лог), для старых релизов — дата создания. */
  accepted_at: string;
  /** Без строк в `tracks` (старые синглы) — один трек с названием релиза. */
  tracks: { title: string; explicit: boolean; duration: number | null }[];
  /** Дата выхода на площадках (YYYY-MM-DD), если артист указал. */
  release_date: string | null;
  /** Когда артист последний раз сохранил заполненный питчинг; null — не заполнял. */
  pitched_at: string | null;
};
