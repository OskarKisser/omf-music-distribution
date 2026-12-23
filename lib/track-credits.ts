import { isAuthorName, isLicenseType, parseTimecodeToSeconds, formatSecondsAsTimecode } from "@/lib/release-rights";

/** Колонка `tracks.credits`: только то, чем трек отличается от паспорта релиза. */
export type TrackCredits = {
  author_full_name?: string;
  music_author?: string;
  license_type?: string;
  tiktok_start_sec?: number;
};

/** Те же поля в форме мастера; пустая строка — как в паспорте. */
export type TrackCreditsForm = {
  authorFullName: string;
  musicAuthor: string;
  licenseType: string;
  tiktokStart: string;
};

export const EMPTY_TRACK_CREDITS: TrackCreditsForm = { authorFullName: "", musicAuthor: "", licenseType: "", tiktokStart: "" };

/** Чистит значение из базы или от клиента; null — у трека своих данных нет и не спрашивали. */
export function parseTrackCredits(raw: unknown): TrackCredits | null {
  if (raw == null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const out: TrackCredits = {};
  if (isAuthorName(text(r.author_full_name))) out.author_full_name = text(r.author_full_name);
  if (isAuthorName(text(r.music_author))) out.music_author = text(r.music_author);
  if (isLicenseType(r.license_type)) out.license_type = r.license_type;
  const sec = r.tiktok_start_sec;
  if (typeof sec === "number" && Number.isFinite(sec) && sec >= 0) out.tiktok_start_sec = Math.floor(sec);
  return out;
}

export function trackCreditsFromForm(form: Partial<TrackCreditsForm> | undefined): TrackCredits {
  return (
    parseTrackCredits({
      author_full_name: form?.authorFullName,
      music_author: form?.musicAuthor,
      license_type: form?.licenseType,
      tiktok_start_sec: parseTimecodeToSeconds(form?.tiktokStart)
    }) ?? {}
  );
}

export function trackCreditsToForm(raw: unknown): TrackCreditsForm {
  const c = parseTrackCredits(raw) ?? {};
  return {
    authorFullName: c.author_full_name ?? "",
    musicAuthor: c.music_author ?? "",
    licenseType: c.license_type ?? "",
    tiktokStart: c.tiktok_start_sec != null ? formatSecondsAsTimecode(c.tiktok_start_sec) : ""
  };
}

/** Паспорт релиза с поправками трека: дальше его читают как обычный релиз. */
export function releaseWithTrackCredits<T extends Record<string, unknown>>(release: T, credits: unknown): T {
  return { ...release, ...(parseTrackCredits(credits) ?? {}) };
}
