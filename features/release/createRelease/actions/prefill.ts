import { parseArtistLinksFromJson } from "@/lib/artist-links";
import { normalizeGenre } from "@/lib/release-rights";
import { parsePerformanceLanguage } from "@/lib/performance-language";
import { parseCollaboratorsFromDb } from "@/lib/collaborators";
import { getReleaseById } from "@/repositories/releases.repo";
import type { CreateMetadata } from "../types";
import { prepareNewReleaseDraft, useCreateReleaseDraftStore } from "../store";

/**
 * Новый релиз с данными прошлого: имя, ФИО, жанр, язык и ссылки на профили. Название, дата, бит и файлы
 * у каждого релиза свои. Уже введённое не затираем. Возвращает паспорт для формы.
 */
export async function startReleaseFromPrevious(previousId: string): Promise<CreateMetadata> {
  // Чужой релиз сервер не отдаст: владельца проверяет `/api/releases/[id]`.
  const previous = await getReleaseById(previousId);
  prepareNewReleaseDraft();

  const store = useCreateReleaseDraftStore.getState();
  const current = store.metadata;
  const untouched = !current.primaryArtist?.trim() && !current.releaseTitle?.trim();
  const metadata: CreateMetadata = {
    ...current,
    primaryArtist:
      current.primaryArtist?.trim() ||
      parseCollaboratorsFromDb(previous.collaborators)[0]?.name?.trim() ||
      String(previous.artist_name ?? "").trim(),
    authorFullName: current.authorFullName?.trim() || (previous.author_full_name?.trim() ?? ""),
    genre: current.genre || normalizeGenre(previous.genre),
    language: untouched ? parsePerformanceLanguage(previous.performance_language) : current.language
  };
  store.setMetadata(metadata);
  if (!Object.values(store.releaseArtistLinks).some((v) => typeof v === "string" && v.trim())) {
    store.setReleaseArtistLinks(parseArtistLinksFromJson(previous.artist_links));
  }
  return metadata;
}
