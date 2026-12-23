import { parsePerformanceLanguage } from "@/lib/performance-language";
import { formatSecondsAsTimecode } from "@/lib/release-rights";
import { parseTrackCredits } from "@/lib/track-credits";
import type { WavStats } from "@/lib/server/wav-analysis";
import type { ReleaseRecord, ReleaseTrackRow } from "@/repositories/releases/types";

/** Результат проверки WAV одного трека: цифры или почему не вышло. */
export type TrackCheck = { index: number; stats: WavStats } | { index: number; error: string };

const LEAD_SILENCE_SEC = 3;
const TAIL_SILENCE_SEC = 6;
const QUIET_RMS_DB = -24;
/** Одиночные срезы есть почти в любом громком мастере, замечание — когда их много. */
const CLIPPED_SPOTS_PER_MIN = 30;

const seconds = (v: number) => `${Math.round(v)} сек`;

/**
 * Замечания к материалу простым текстом. Это подсказки перед прослушиванием, а не запрет:
 * тихое вступление или жёсткий лимитер могут быть задумкой.
 */
export function buildMaterialNotes(
  release: Pick<ReleaseRecord, "lyrics" | "performance_language" | "tiktok_start_sec">,
  tracks: ReleaseTrackRow[],
  checks: TrackCheck[]
): string[] {
  const notes: string[] = [];
  const sorted = [...tracks].sort((a, b) => a.index - b.index);
  const single = sorted.length === 1;
  const name = (t: ReleaseTrackRow, i: number) => `«${t.title.trim() || `Трек ${i + 1}`}»`;
  const byIndex = new Map(checks.map((c) => [c.index, c]));
  const firstByHash = new Map<string, string>();

  sorted.forEach((t, i) => {
    const check = byIndex.get(t.index);
    const say = (text: string) => notes.push(`${name(t, i)}: ${text}`);
    if (!check) return;
    if ("error" in check) {
      say(`не удалось проверить WAV (${check.error})`);
      return;
    }
    const s = check.stats;
    const twin = firstByHash.get(s.hash);
    if (twin) say(`тот же файл, что и ${twin}`);
    else firstByHash.set(s.hash, name(t, i));

    if (s.peakDb == null || s.leadSilenceSec >= s.durationSec) {
      say("в файле тишина");
      return;
    }
    if (s.leadSilenceSec >= LEAD_SILENCE_SEC) say(`тишина в начале, ${seconds(s.leadSilenceSec)}`);
    if (s.tailSilenceSec >= TAIL_SILENCE_SEC) say(`тишина в конце, ${seconds(s.tailSilenceSec)}`);
    if (s.peakDb > 0.1) say(`перегруз: пик +${s.peakDb.toFixed(1)} дБ, при выгрузке срежется`);
    else if (s.clippedSpots / Math.max(s.durationSec / 60, 0.5) >= CLIPPED_SPOTS_PER_MIN) {
      say("похоже на перегруз: волна часто срезана, послушай");
    }
    const own = parseTrackCredits(t.credits)?.tiktok_start_sec;
    if (own != null && own >= s.durationSec) say(`отрывок TikTok с ${formatSecondsAsTimecode(own)}, а трек короче`);
    if (s.rmsDb != null && s.rmsDb < QUIET_RMS_DB) say(`тихий, средняя громкость ${Math.round(s.rmsDb)} дБ`);
  });

  const durations = checks.flatMap((c) => ("stats" in c ? [c.stats.durationSec] : []));
  const start = release.tiktok_start_sec;
  // Отрывок из паспорта общий на альбом: ошибка точна, только если он дальше конца всех треков.
  if (typeof start === "number" && durations.length === sorted.length && durations.length > 0 && start >= Math.max(...durations)) {
    notes.push(`Отрывок TikTok с ${formatSecondsAsTimecode(start) || seconds(start)}, а ${single ? "трек короче" : "все треки короче"}`);
  }

  if (parsePerformanceLanguage(release.performance_language) !== "Instrumental") {
    const without = sorted.map((t, i) => ({ t, i })).filter(({ t }) => !t.lyrics?.trim());
    // У старых релизов текст один на весь релиз и по трекам не разложен.
    const onlyShared = without.length === sorted.length && Boolean(release.lyrics?.trim());
    if (without.length > 0 && !onlyShared) {
      notes.push(
        without.length === sorted.length
          ? single ? "Нет текста песни" : "Нет текстов ни у одного трека"
          : `Нет текста: ${without.map(({ t, i }) => name(t, i)).join(", ")}`
      );
    }
  }
  return notes;
}
