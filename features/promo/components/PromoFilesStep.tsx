"use client";

import type { Dispatch, RefObject, SetStateAction } from "react";
import { Check, ImagePlus, Music2, Pause, Play, Plus, X } from "lucide-react";
import type { PromoOrder } from "@/features/promo/api";
import { FieldLabel, TrackPlayer } from "@/features/promo/components/PromoParts";
import type { ParsedSnippet, SnippetDraft } from "@/features/promo/wizard";
import { hapticMap } from "@/lib/haptic-map";
import { PROMO_LIMITS } from "@/lib/promo/order";
import { cn } from "@/lib/utils";

const TIME_INPUT =
  "omf-focus h-11 w-[68px] rounded-[10px] border border-omf-line bg-omf-bg text-center text-[16px] tabular-nums text-omf-ink placeholder:text-omf-disabled";

function UploadRing({ pct }: { pct: number }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-black/55 text-[15px] font-semibold tabular-nums text-white">
      {pct}%
    </div>
  );
}

type Props = {
  order: PromoOrder;
  coverSrc: string | null;
  /** Прогресс загрузки, `null` — не грузится. */
  coverPct: number | null;
  trackSrc: string | null;
  trackPct: number | null;
  duration: number | null;
  audioRef: RefObject<HTMLAudioElement | null>;
  snippets: SnippetDraft[];
  parsedSnippets: ParsedSnippet[];
  playingIdx: number | null;
  setSnippets: Dispatch<SetStateAction<SnippetDraft[]>>;
  onCover: (file: File) => void;
  onTrack: (file: File) => void;
  onPlay: (index: number) => void;
  onAddAt: (sec: number) => void;
};

/** Шаг 1: обложка, трек и отрезки. */
export function PromoFilesStep({
  order,
  coverSrc,
  coverPct,
  trackSrc,
  trackPct,
  duration,
  audioRef,
  snippets,
  parsedSnippets,
  playingIdx,
  setSnippets,
  onCover,
  onTrack,
  onPlay,
  onAddAt
}: Props) {
  return (
    <section className="flex flex-col gap-5">
      <div className="grid grid-cols-[112px_1fr] gap-3">
        <label
          className={cn(
            "omf-focus relative block aspect-square cursor-pointer overflow-hidden rounded-control bg-omf-surface",
            coverSrc ? "" : "border border-dashed border-omf-line-strong"
          )}
        >
          <input
            type="file"
            accept="image/jpeg,image/png,.jpg,.jpeg,.png"
            className="sr-only"
            disabled={coverPct != null}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) onCover(f);
            }}
          />
          {coverSrc ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={coverSrc} alt="Обложка" className="h-full w-full object-cover" />
          ) : (
            <span className="flex h-full flex-col items-center justify-center gap-1.5 text-[12.5px] text-omf-graphite">
              <ImagePlus className="h-6 w-6" aria-hidden />
              Обложка
            </span>
          )}
          {coverPct != null ? <UploadRing pct={coverPct} /> : null}
        </label>

        <div className="flex min-w-0 flex-col justify-between gap-2">
          <div>
            <p className="text-[14px] font-medium">
              {order.cover_url && coverPct == null ? (
                <span className="inline-flex items-center gap-1">
                  <Check className="h-4 w-4 text-omf-green" aria-hidden /> Обложка {order.cover_width}×{order.cover_height}
                </span>
              ) : (
                "Обложка"
              )}
            </p>
            <p className="mt-0.5 text-[12.5px] leading-snug text-omf-graphite">JPG/PNG, квадрат от 1500, лучше 3000</p>
          </div>
          <label
            className={cn(
              "omf-focus relative flex min-h-[48px] cursor-pointer items-center gap-2 overflow-hidden rounded-control border px-3 text-[14px]",
              order.track_url ? "border-omf-line bg-omf-surface" : "border-dashed border-omf-line-strong bg-omf-surface"
            )}
          >
            <input
              type="file"
              accept="audio/wav,audio/x-wav,audio/mpeg,.wav,.mp3"
              className="sr-only"
              disabled={trackPct != null}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) onTrack(f);
              }}
            />
            {trackPct != null ? (
              <span
                aria-hidden
                className="absolute inset-y-0 left-0 bg-[var(--omf-accent-soft)] transition-[width]"
                style={{ width: `${trackPct}%` }}
              />
            ) : null}
            <Music2 className="relative h-4 w-4 shrink-0 text-omf-graphite" aria-hidden />
            <span className="relative min-w-0 truncate">
              {trackPct != null
                ? `Трек загружается… ${trackPct}%`
                : order.track_url
                  ? "Заменить трек"
                  : "Трек WAV или MP3"}
            </span>
          </label>
        </div>
      </div>

      {trackSrc ? (
        <TrackPlayer
          audioRef={audioRef}
          src={trackSrc}
          duration={duration}
          filename={order.track_filename}
          ranges={parsedSnippets
            .filter((p) => p.startSec != null && p.endSec != null && p.endSec > p.startSec)
            .map((p) => ({ start: p.startSec as number, end: p.endSec as number }))}
          canAdd={
            snippets.some((x) => !x.start && !x.end) || snippets.length < PROMO_LIMITS.maxSnippets
          }
          onAddHere={onAddAt}
        />
      ) : null}

      <div>
        <FieldLabel aside={`${PROMO_LIMITS.minSnippetSec}–${PROMO_LIMITS.maxSnippetSec} сек, до ${PROMO_LIMITS.maxSnippets}`}>
          Отрезки — каждый станет роликом
        </FieldLabel>
        <div className="flex flex-col gap-2">
          {snippets.map((s, i) => {
            const p = parsedSnippets[i];
            const touched = s.start !== "" && s.end !== "";
            return (
              <div key={i} className="glass-card px-3 py-2.5">
                <div className="flex items-center gap-2">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-omf-surface-2 text-[12px] font-semibold text-omf-graphite">
                    {i + 1}
                  </span>
                  {(["start", "end"] as const).map((field, k) => (
                    <span key={field} className="flex items-center gap-2">
                      {k === 1 ? <span className="text-omf-faint">–</span> : null}
                      <input
                        className={cn(TIME_INPUT, touched && p.err ? "border-omf-red" : "")}
                        value={s[field]}
                        inputMode="decimal"
                        aria-label={`${field === "start" ? "Начало" : "Конец"} отрезка ${i + 1}`}
                        placeholder="м:сс"
                        maxLength={5}
                        onChange={(e) => {
                          const v = e.target.value.replace(/[^\d:]/g, "");
                          setSnippets((list) => list.map((x, j) => (j === i ? { ...x, [field]: v } : x)));
                        }}
                      />
                    </span>
                  ))}
                  <span className="ml-auto flex items-center gap-1">
                    <button
                      type="button"
                      disabled={!!p.err || !trackSrc}
                      onClick={() => onPlay(i)}
                      aria-label={playingIdx === i ? "Остановить" : `Прослушать отрезок ${i + 1}`}
                      className="omf-focus flex h-10 w-10 items-center justify-center rounded-full bg-omf-surface-2 text-omf-ink disabled:opacity-35"
                    >
                      {playingIdx === i ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="ml-0.5 h-4 w-4" aria-hidden />}
                    </button>
                    {snippets.length > 1 ? (
                      <button
                        type="button"
                        aria-label={`Удалить отрезок ${i + 1}`}
                        className="omf-focus flex h-8 w-8 items-center justify-center rounded-full text-omf-faint"
                        onClick={() => setSnippets((list) => list.filter((_, j) => j !== i))}
                      >
                        <X className="h-4 w-4" aria-hidden />
                      </button>
                    ) : null}
                  </span>
                </div>
                {touched && p.err ? (
                  <p className="mt-1.5 pl-8 text-[12.5px] text-omf-red">{p.err}</p>
                ) : !p.err && p.startSec != null && p.endSec != null ? (
                  <p className="mt-1.5 pl-8 text-[12.5px] text-omf-graphite">{p.endSec - p.startSec} сек</p>
                ) : null}
              </div>
            );
          })}
          {snippets.length < PROMO_LIMITS.maxSnippets ? (
            <button
              type="button"
              className="omf-focus glass flex h-11 items-center justify-center gap-1.5 rounded-control text-[14px] text-omf-graphite"
              onClick={() => {
                hapticMap.impactLight();
                setSnippets((list) => [...list, { start: "", end: "" }]);
              }}
            >
              <Plus className="h-4 w-4" aria-hidden /> Ещё отрезок
            </button>
          ) : null}
        </div>
        {trackSrc ? (
          <p className="mt-2 text-[12.5px] leading-snug text-omf-faint">
            Слушайте трек и жмите «+ Отрезок отсюда» в нужном месте — время подставится само.
          </p>
        ) : null}
      </div>
    </section>
  );
}
