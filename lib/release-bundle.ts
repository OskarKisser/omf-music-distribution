import { buildColleagueReleaseForm, formatReleaseDateRu, type AdminReleaseRow } from "@/lib/admin-release-metadata";
import { claimUniqueFilename, sanitizeTrackFilename } from "@/lib/track-filename";
import { getReleaseDisplayTitle, type ReleaseTrackRow } from "@/repositories/releases/types";

/** Файл архива: либо готовый текст, либо адрес, откуда его скачать. */
export type BundleEntry =
  | { name: string; kind: "text"; content: string }
  | { name: string; kind: "audio" | "artwork"; url: string };

/** Название в середине имени файла: точки и пробелы по краям тут не мешают, длину ограничиваем. */
function namePart(raw: unknown, fallback: string): string {
  const cleaned = typeof raw === "string" ? sanitizeTrackFilename(raw.replace(/[/\\]/g, "_")) : null;
  return cleaned ? Array.from(cleaned).slice(0, 80).join("").trim() : fallback;
}

function urlExtension(url: string, fallback: string): string {
  const path = url.split(/[?#]/)[0];
  return path.match(/\.([a-z0-9]{2,5})$/i)?.[1].toLowerCase() ?? fallback;
}

/** «Артист - Название (12.01.2027).zip» */
export function releaseBundleFilename(release: AdminReleaseRow): string {
  const date = formatReleaseDateRu(release.release_date);
  const artist = namePart(release.artist_name, "Артист");
  const title = namePart(getReleaseDisplayTitle(release), "Релиз");
  return `${artist} - ${title}${date ? ` (${namePart(date, "")})` : ""}.zip`;
}

/** Состав архива для отгрузки: форма, обложка, пронумерованные треки и тексты рядом с ними. */
export function buildReleaseBundleEntries(release: AdminReleaseRow, tracks: ReleaseTrackRow[]): BundleEntry[] {
  const entries: BundleEntry[] = [];
  const missing: string[] = [];
  const used = new Set<string>();
  const claim = (name: string) => claimUniqueFilename(name, used);
  const text = (name: string, content: string) => entries.push({ name: claim(name), kind: "text", content });
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

  text("Форма релиза.txt", `${buildColleagueReleaseForm(release, tracks)}\n`);

  const artwork = str(release.artwork_url);
  if (artwork) entries.push({ name: claim(`Обложка.${urlExtension(artwork, "jpg")}`), kind: "artwork", url: artwork });
  else missing.push("обложка");

  const sorted = [...tracks].sort((a, b) => a.index - b.index);
  sorted.forEach((t, i) => {
    const base = `${String(i + 1).padStart(2, "0")} - ${namePart(t.title, `Трек ${i + 1}`)}`;
    const audio = str(t.file_path);
    if (audio) entries.push({ name: claim(`${base}.wav`), kind: "audio", url: audio });
    else missing.push(`WAV: ${base}`);
    const lyrics = str(t.lyrics);
    if (lyrics) text(`${base}.txt`, `${lyrics}\n`);
  });

  // Старые релизы: один общий файл и текст без строк в `tracks`.
  if (sorted.length === 0) {
    const audio = str(release.audio_url);
    const name = `01 - ${namePart(getReleaseDisplayTitle(release), "Трек 1")}.${urlExtension(audio, "wav")}`;
    if (audio) entries.push({ name: claim(name), kind: "audio", url: audio });
    else missing.push("WAV");
  }
  const releaseLyrics = str(release.lyrics);
  if (releaseLyrics) text("Текст релиза.txt", `${releaseLyrics}\n`);

  // Неполный архив должен быть виден сразу, а не при отгрузке.
  if (missing.length > 0) text("НЕ ХВАТАЕТ ФАЙЛОВ.txt", `В релизе нет:\n${missing.map((m) => `- ${m}`).join("\n")}\n`);
  return entries;
}
