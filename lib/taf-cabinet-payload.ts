import { parseArtistLinksFromJson } from "@/lib/artist-links";
import type { AdminReleaseRow } from "@/lib/admin-release-metadata";
import { featuringNamesFromCollaboratorsJson, parseCollaboratorsFromDb } from "@/lib/collaborators";
import { parsePerformanceLanguage, type PerformanceLanguage } from "@/lib/performance-language";
import { formatSecondsAsTimecode, isAuthorName, normalizeGenre } from "@/lib/release-rights";
import { parseTrackCredits, releaseWithTrackCredits } from "@/lib/track-credits";
import { getReleaseDisplayTitle, type ReleaseTrackRow } from "@/repositories/releases/types";

const LABEL = "OMF";

/** Наш жанр → значение из словаря кабинета TAF (Koala). «Другое» выбирают руками. */
const GENRES: Record<string, string> = {
  "Hip-Hop/Rap": "RAP/HIP HOP",
  Trap: "TRAP",
  Drill: "RAP/HIP HOP",
  Phonk: "RAP/HIP HOP",
  "R&B/Soul": "R&B",
  Pop: "Pop",
  Indie: "INDIE",
  Alternative: "ALTERNATIVE",
  Rock: "Rock",
  Electronic: "Electronic",
  House: "HOUSE",
  Techno: "TECHNO",
  Dance: "DANCE",
  "Lo-Fi": "CHILL OUT",
  Soul: "SOUL",
  Funk: "FUNK",
  Disco: "DISCO",
  "Deep House": "DEEP HOUSE",
  Trance: "TRANCE",
  Ambient: "AMBIENT",
  Experimental: "EXPERIMENTAL",
  "Indie Rock": "INDIE ROCK",
  Punk: "PUNK",
  Metal: "METAL",
  Folk: "FOLK",
  Jazz: "Jazz",
  Blues: "BLUES",
  "Singer/Songwriter": "Singer/Songwriter",
  Chanson: "Russian Chanson",
  Classical: "Classical",
  Soundtrack: "Soundtrack",
  Instrumental: "Instrumental"
};

const LANGUAGES: Record<PerformanceLanguage, string> = {
  RU: "Russian",
  EN: "English",
  UA: "Ukrainian",
  KZ: "Kazakh",
  BY: "Byelorussian",
  UZ: "Uzbek",
  TT: "Tatar",
  BA: "Bashkir",
  AZ: "Azerbaijani",
  AM: "Armenian",
  GE: "Georgian",
  TR: "Turkish",
  DE: "German",
  FR: "French",
  ES: "Spanish",
  IT: "Italian",
  PL: "Polish",
  Instrumental: "",
  Other: ""
};

type CabinetArtist = { name: string; role: "main" | "feat" };
type CabinetAuthor = { name: string; role: "composer" | "lyricist"; share: number | null };

export type CabinetPayload = {
  title: string;
  version: string;
  primary_artists: string[];
  feat_artists: string[];
  genre: string;
  subgenre: string;
  label_name: string;
  c_year: string;
  c_line: string;
  p_year: string;
  p_line: string;
  release_date: string | null;
  original_release_date: null;
  note_to_label: string;
  artist_links: Record<string, Record<string, string>>;
  tracks: {
    id: null;
    position: number;
    title: string;
    version: string;
    genre: string;
    preview_start: string;
    is_cover: boolean;
    is_instrumental: boolean;
    is_explicit: boolean;
    has_drug_refs: boolean;
    artists: CabinetArtist[];
    authors: CabinetAuthor[];
    language: string;
    ai_phonogram: string;
    ai_work: string;
    lyrics: string;
  }[];
};

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** Метка в примечании: по ней находим свой черновик и не заводим релиз дважды. */
export function cabinetMarker(releaseId: string): string {
  return `OMF ID: ${releaseId}`;
}

export function sortTracks(tracks: ReleaseTrackRow[]): ReleaseTrackRow[] {
  return [...tracks].sort((a, b) => a.index - b.index);
}

function trackAuthors(
  release: AdminReleaseRow,
  instrumental: boolean
): { authors: CabinetAuthor[]; hasComposer: boolean; samePerson: boolean } {
  const lyricist = str(release.author_full_name);
  const beatmaker = str(release.music_author);
  const composer = release.license_type === "own" ? lyricist : isAuthorName(beatmaker) ? beatmaker : "";
  const authors: CabinetAuthor[] = [];
  // Один человек: 100% одной строкой, как в уже отгруженных релизах. Разные люди: доли не угадываем.
  const samePerson = composer !== "" && composer.toLowerCase() === lyricist.toLowerCase();
  if (composer) authors.push({ name: composer, role: "composer", share: samePerson ? 100 : null });
  if (lyricist && !instrumental) authors.push({ name: lyricist, role: "lyricist", share: samePerson ? 0 : null });
  return { authors, hasComposer: composer !== "", samePerson };
}

/** Поля формы кабинета и список того, что в черновике нужно проверить или дозаполнить руками. */
export function buildCabinetPayload(
  release: AdminReleaseRow,
  tracks: ReleaseTrackRow[]
): { payload: CabinetPayload; warnings: string[] } {
  const warnings: string[] = [];
  const sorted = sortTracks(tracks);
  const single = sorted.length === 1;

  const artist = str(release.artist_name);
  const feats = featuringNamesFromCollaboratorsJson(release.collaborators);
  const genre = GENRES[normalizeGenre(release.genre as string | null)] ?? "";
  if (!genre) warnings.push("выбери жанр");

  const date = /^\d{4}-\d{2}-\d{2}/.exec(str(release.release_date))?.[0] ?? null;
  if (!date) warnings.push("укажи дату публикации");
  const year = date?.slice(0, 4) ?? String(new Date().getFullYear());

  const performance = parsePerformanceLanguage(release.performance_language);
  const instrumental = performance === "Instrumental";
  const language = LANGUAGES[performance];
  if (!language && !instrumental) warnings.push("выбери язык текста");
  // До декабря 2026 язык не сохранялся: у таких релизов «русский» — только предположение.
  if (!str(release.performance_language)) warnings.push("проверь язык текста");
  if (instrumental) warnings.push("у инструментала кабинет может попросить автора текста и язык");

  const credits = sorted.map((t) => trackAuthors(releaseWithTrackCredits(release, t.credits), instrumental));
  if (credits.some((c) => !c.hasComposer)) warnings.push("укажи композитора");
  if (instrumental || credits.some((c) => !c.samePerson)) warnings.push("проверь авторов и укажи доли");

  // Общий на альбом отрывок ставим только первому треку, свой — тому, где он указан.
  const previews = sorted.map((t, i) => {
    const own = parseTrackCredits(t.credits)?.tiktok_start_sec;
    const sec = own ?? (i === 0 ? release.tiktok_start_sec : null);
    return typeof sec === "number" ? formatSecondsAsTimecode(sec) : "";
  });
  const trackFeats = sorted.some((t) => t.featuring_artists != null);
  if (!single && feats.length > 0 && !trackFeats) warnings.push("расставь фиты по трекам");
  if (!single && previews.some((p) => !p) && previews.some(Boolean)) warnings.push("проверь старт предпрослушивания у треков");
  // Общие на релиз текст и мат нельзя приписать конкретному треку.
  if (!single && str(release.lyrics) && !sorted.some((t) => str(t.lyrics))) warnings.push("добавь тексты к трекам");
  if (!single && Boolean(release.explicit ?? release.is_explicit) && !sorted.some((t) => t.explicit)) {
    warnings.push("отметь мат у нужных треков");
  }
  warnings.push("отметь использование AI и упоминание наркотиков");

  const links = parseArtistLinksFromJson(release.artist_links);
  const primary = parseCollaboratorsFromDb(release.collaborators).find((c) => c.role === "primary");
  const cabinetLinks = Object.fromEntries(
    Object.entries({
      spotify: links.spotify || primary?.spotifyUrl || "",
      apple_music: links.apple || primary?.appleUrl || "",
      yandex: links.yandex,
      vk_music_url: links.vk
    })
      .map(([k, v]) => [k, v.trim()])
      .filter(([, v]) => v)
  );

  return {
    warnings,
    payload: {
      title: getReleaseDisplayTitle(release),
      version: "",
      primary_artists: artist ? [artist] : [],
      feat_artists: feats,
      genre,
      subgenre: genre,
      label_name: LABEL,
      c_year: year,
      c_line: `© ${year} ${LABEL}`,
      p_year: year,
      p_line: `℗ ${year} ${LABEL}`,
      release_date: date,
      original_release_date: null,
      note_to_label: cabinetMarker(release.id),
      artist_links: artist ? { [artist.toLowerCase()]: { name: artist, ...cabinetLinks } } : {},
      tracks: sorted.map((t, i) => ({
        id: null,
        position: i + 1,
        title: str(t.title),
        version: "",
        genre,
        preview_start: previews[i] ? previews[i].padStart(5, "0") : "",
        is_cover: false,
        is_instrumental: instrumental,
        is_explicit: Boolean(t.explicit) || (single && Boolean(release.explicit ?? release.is_explicit)),
        has_drug_refs: false,
        artists: [
          ...(artist ? [{ name: artist, role: "main" as const }] : []),
          ...(single ? feats : (t.featuring_artists ?? [])).map((name) => ({ name, role: "feat" as const }))
        ],
        authors: credits[i].authors,
        language,
        ai_phonogram: "",
        ai_work: "",
        lyrics: str(t.lyrics) || (single ? str(release.lyrics) : "")
      }))
    }
  };
}
