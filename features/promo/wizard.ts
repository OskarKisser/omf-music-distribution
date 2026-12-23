import type { PromoOrder } from "@/features/promo/api";
import type { PromoMood, PromoSnippetRow, PromoStyle } from "@/lib/promo/order";
import { formatMinSec } from "@/lib/promo/order";

/** Отрезок, как его ввёл клиент: «м:сс». */
export type SnippetDraft = { start: string; end: string };

/** Разобранный отрезок: секунды и текст ошибки. */
export type ParsedSnippet = { startSec: number | null; endSec: number | null; err: string | null };

/** Всё, что нужно для превью ролика. */
export type PromoPreview = {
  coverUrl: string | null;
  artist: string;
  title: string;
  tag: string;
  artistBelow: boolean;
  style: PromoStyle | null;
  mood: PromoMood | null;
};

export function snippetsFromRows(rows: PromoSnippetRow[]): SnippetDraft[] {
  const list = [...rows].sort((a, b) => a.idx - b.idx).map((s) => ({ start: formatMinSec(s.start_sec), end: formatMinSec(s.end_sec) }));
  return list.length ? list : [{ start: "", end: "" }];
}

/** Ответ загрузки обложки и трека приходит целым заказом; при параллельной загрузке берём только своё. */
export function pickCover(o: PromoOrder): Partial<PromoOrder> {
  return {
    cover_url: o.cover_url,
    cover_filename: o.cover_filename,
    cover_mime: o.cover_mime,
    cover_bytes: o.cover_bytes,
    cover_width: o.cover_width,
    cover_height: o.cover_height
  };
}

export function pickTrack(o: PromoOrder): Partial<PromoOrder> {
  return {
    track_url: o.track_url,
    track_filename: o.track_filename,
    track_mime: o.track_mime,
    track_bytes: o.track_bytes,
    track_duration_sec: o.track_duration_sec
  };
}
