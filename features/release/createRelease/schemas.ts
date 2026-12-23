import { z } from "zod";
import { RELEASE_TYPE_VALUES } from "@/lib/db-enums";
import { PERFORMANCE_LANGUAGE_VALUES } from "@/lib/performance-language";
import { FIXED_RELEASE_LABEL } from "./constants";
import { isAuthorName, isKnownGenre, isLicenseType, parseTimecodeToSeconds } from "@/lib/release-rights";

export { FIXED_RELEASE_LABEL };

export const metadataSchema = z.object({
  releaseTitle: z
    .string()
    .trim()
    .min(1, "Укажите название релиза")
    .max(200, "Название слишком длинное (макс. 200 символов)"),
  releaseType: z.enum(RELEASE_TYPE_VALUES),
  genre: z.string().min(1, "Выберите основной жанр").refine(isKnownGenre, "Выберите жанр из списка"),
  subgenre: z.string().default(""),
  language: z
    .enum(PERFORMANCE_LANGUAGE_VALUES, { message: "Выберите язык исполнения" })
    .refine((v) => v !== "Other", "Выберите язык из списка"),
  label: z.literal(FIXED_RELEASE_LABEL),
  primaryArtist: z
    .string()
    .trim()
    .min(1, "Укажите имя артиста")
    .max(120, "Имя артиста слишком длинное (макс. 120 символов)"),
  releaseDate: z
    .string()
    .min(1, "Укажите дату релизного издания")
    .refine((value) => {
      const selected = new Date(`${value}T00:00:00`);
      if (Number.isNaN(selected.getTime())) return false;
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const minDate = new Date(today);
      minDate.setDate(minDate.getDate() + 5);
      return selected >= minDate;
    }, "Дата релизного издания должна быть не раньше чем через 5 дней от сегодняшней даты"),
  explicit: z.boolean(),
  authorFullName: z
    .string()
    .trim()
    .min(1, "Укажите ФИО артиста")
    .refine(isAuthorName, "Укажите настоящие ФИО артиста")
    .max(200, "ФИО слишком длинное (макс. 200 символов)"),
  musicAuthor: z
    .string()
    .trim()
    .min(1, "Укажите автора бита")
    .refine(isAuthorName, "Укажите ФИО битмейкера, прочерк не подойдёт")
    .max(200, "Слишком длинно (макс. 200 символов)"),
  licenseType: z.string().refine(isLicenseType, "Выберите условия использования бита"),
  /** Начало отрывка для TikTok в формате «м:сс». */
  tiktokStart: z
    .string()
    .trim()
    .min(1, "Укажите, с какой секунды начинается отрывок")
    .refine((v) => parseTimecodeToSeconds(v) != null, "Формат: 0:45 или 1:05")
});

/**
 * Lenient metadata schema for hydrating already saved releases/drafts.
 * Keeps shape checks but does not enforce the "today + 5 days" business rule
 * to avoid breaking older drafts created before the rule changed.
 */
export const metadataHydrateSchema = z.object({
  releaseTitle: z.string().trim().min(1, "Укажите название релиза"),
  releaseType: z.enum(RELEASE_TYPE_VALUES),
  genre: z.string().min(1, "Выберите основной жанр"),
  subgenre: z.string().default(""),
  language: z.enum(PERFORMANCE_LANGUAGE_VALUES, {
    message: "Выберите язык исполнения"
  }),
  label: z.literal(FIXED_RELEASE_LABEL),
  primaryArtist: z.string().trim().min(1, "Укажите имя артиста"),
  releaseDate: z.string().min(1, "Укажите дату релизного издания"),
  explicit: z.boolean(),
  authorFullName: z.string(),
  musicAuthor: z.string(),
  licenseType: z.string(),
  tiktokStart: z.string()
});

const assetsSchema = z.object({
  artworkUrl: z.string().url().nullable().default(null)
});

/** Поля трека, если он отличается от паспорта; пусто — как в паспорте. */
const trackCreditsSchema = z.object({
  authorFullName: z.string().trim().max(200, "ФИО слишком длинное").refine((v) => !v || isAuthorName(v), "Укажите настоящие ФИО").optional().default(""),
  musicAuthor: z.string().trim().max(200, "Слишком длинно").refine((v) => !v || isAuthorName(v), "Укажите ФИО битмейкера").optional().default(""),
  licenseType: z.string().refine((v) => !v || isLicenseType(v), "Выберите условия").optional().default(""),
  tiktokStart: z.string().trim().refine((v) => !v || parseTimecodeToSeconds(v) != null, "Формат: 0:45 или 1:05").optional().default(""),
});

const trackSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Укажите название трека")
    .max(200, "Название трека слишком длинное (макс. 200 символов)"),
  explicit: z.boolean().default(false),
  lyrics: z
    .string()
    .max(32000, "Текст песни слишком длинный (макс. 32 000 символов)")
    .optional()
    .default(""),
  /** Доп. артисты (фит) для этого трека; в БД уезжают объединённым списком на релиз. */
  featuringArtistNames: z
    .array(z.string())
    .max(12, "Не более 12 дополнительных артистов на трек")
    .optional()
    .default([]),
  credits: trackCreditsSchema.optional()
});

export const tracksSchema = z.object({
  tracks: z.array(trackSchema).min(1, "Добавьте хотя бы один трек")
});

export function isMetadataComplete(input: unknown): boolean {
  return metadataSchema.safeParse(input).success;
}

export function isAssetsComplete(input: unknown): boolean {
  return assetsSchema.safeParse(input).success && Boolean((input as { artworkUrl?: unknown })?.artworkUrl);
}

/**
 * releaseType rules:
 *   "single"        → exactly 1 track required
 *   "ep" | "album"  → at least 2 tracks required
 *   undefined       → at least 1 track (backward-compatible fallback)
 */
export function isTracksComplete(input: unknown, releaseType?: string): boolean {
  const parsed = tracksSchema.safeParse(input);
  if (!parsed.success) return false;
  const { tracks } = parsed.data;
  if (!tracks.every((t) => t.title.trim().length > 0)) return false;

  if (releaseType === "single") return tracks.length === 1;
  if (releaseType === "ep" || releaseType === "album") return tracks.length >= 2;
  return tracks.length >= 1;
}
