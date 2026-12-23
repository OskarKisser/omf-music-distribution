/** Язык исполнения (DSP / модерация). */
export const PERFORMANCE_LANGUAGE_VALUES = [
  "RU", "EN", "Instrumental", "UA", "KZ", "BY", "UZ", "TT", "BA", "AZ", "AM", "GE",
  "TR", "DE", "FR", "ES", "IT", "PL", "Other"
] as const;

export type PerformanceLanguage = (typeof PERFORMANCE_LANGUAGE_VALUES)[number];

export const PERFORMANCE_LANGUAGE_LABELS: Record<PerformanceLanguage, string> = {
  RU: "Русский",
  EN: "English",
  Instrumental: "Инструментал",
  UA: "Українська",
  KZ: "Қазақша",
  BY: "Беларуская",
  UZ: "Oʻzbekcha",
  TT: "Татарча",
  BA: "Башҡортса",
  AZ: "Azərbaycanca",
  AM: "Հայերեն",
  GE: "ქართული",
  TR: "Türkçe",
  DE: "Deutsch",
  FR: "Français",
  ES: "Español",
  IT: "Italiano",
  PL: "Polski",
  Other: "Другой"
};

/** Что можно выбрать в форме: «Другой» остался только у старых релизов, кабинет дистрибьютора его не принимает. */
export const PERFORMANCE_LANGUAGE_OPTIONS = PERFORMANCE_LANGUAGE_VALUES.filter((v) => v !== "Other");

export function parsePerformanceLanguage(raw: unknown): PerformanceLanguage {
  if (
    typeof raw === "string" &&
    (PERFORMANCE_LANGUAGE_VALUES as readonly string[]).includes(raw)
  ) {
    return raw as PerformanceLanguage;
  }
  return "RU";
}
