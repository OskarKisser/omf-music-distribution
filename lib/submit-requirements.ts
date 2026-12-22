import { isAuthorName, isKnownGenre, isLicenseType } from "@/lib/release-rights";
import { PERFORMANCE_LANGUAGE_OPTIONS } from "@/lib/performance-language";

type Row = Record<string, unknown>;

/** Без этого кабинет дистрибьютора не примет релиз. Первая ошибка показывается артисту. */
export function collectSubmitProblems(release: Row, tracks: Row[]): string[] {
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const out: string[] = [];
  if (!isKnownGenre(text(release.genre))) out.push("Выбери жанр из списка в паспорте релиза.");
  if (!(PERFORMANCE_LANGUAGE_OPTIONS as readonly string[]).includes(text(release.performance_language))) {
    // Пусто бывает и у версии приложения, открытой до обновления: она язык не присылает.
    out.push("Выбери язык исполнения в паспорте. Если он уже выбран, закрой приложение и открой снова.");
  }
  if (!text(release.release_date)) out.push("Укажи дату релиза.");
  if (!text(release.artwork_url)) out.push("Загрузи обложку.");
  if (!isAuthorName(text(release.author_full_name))) out.push("Укажи ФИО артиста в паспорте релиза.");
  if (!isAuthorName(text(release.music_author))) out.push("Укажи автора бита в паспорте релиза, прочерк не подойдёт.");
  if (!isLicenseType(release.license_type)) out.push("Выбери условия использования бита.");
  tracks.forEach((t, i) => {
    if (!text(t.file_path)) out.push(`Трек ${i + 1}: загрузи WAV.`);
  });
  if (tracks.length > 1 && release.explicit === true && !tracks.some((t) => t.explicit === true)) {
    out.push("Отметь на шаге «Треки», в каких треках есть мат.");
  }
  return out;
}
