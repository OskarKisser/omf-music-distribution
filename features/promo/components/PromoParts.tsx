"use client";

import { useEffect, useState, type RefObject } from "react";
import { Pause, Play } from "lucide-react";
import { hapticMap } from "@/lib/haptic-map";
import { formatMinSec, type PromoMood, type PromoStyle } from "@/lib/promo/order";
import { cn } from "@/lib/utils";

/** Компактный переключатель вариантов в одну строку. */
export function Segmented<T extends string | boolean>({
  value,
  options,
  onChange,
  label
}: {
  value: T | null;
  options: ReadonlyArray<readonly [T, string]>;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="grid gap-1 rounded-control bg-omf-surface p-1"
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map(([v, text]) => {
        const on = value === v;
        return (
          <button
            key={String(v)}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => {
              hapticMap.selectionChanged();
              onChange(v);
            }}
            className={cn(
              "omf-focus h-10 truncate rounded-[10px] px-2 text-[14px] font-medium transition-colors",
              on ? "bg-omf-ultra text-omf-on-accent" : "text-omf-graphite hover:text-omf-ink"
            )}
          >
            {text}
          </button>
        );
      })}
    </div>
  );
}

export function FieldLabel({ children, aside }: { children: string; aside?: string }) {
  return (
    <div className="mb-1.5 flex items-baseline justify-between">
      <span className="text-[13px] text-omf-graphite">{children}</span>
      {aside ? <span className="text-[12px] text-omf-faint">{aside}</span> : null}
    </div>
  );
}

const GRAIN =
  "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='120' height='120'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/></filter><rect width='100%' height='100%' filter='url(%23n)' opacity='0.9'/></svg>\")";

/** Схематичный макет ролика 9:16: обновляется прямо при вводе. */
export function PromoMock({
  coverUrl,
  artist,
  title,
  tag,
  artistBelow,
  style,
  mood,
  className
}: {
  coverUrl: string | null;
  artist: string;
  title: string;
  tag: string;
  artistBelow: boolean;
  style: PromoStyle | null;
  mood: PromoMood | null;
  className?: string;
}) {
  const st = style ?? "card";
  const mono = mood === "energetic";
  const a = artist.trim() || "Ник артиста";
  const t = title.trim() || "Название";
  const lines = artistBelow
    ? [
        { text: t, strong: true },
        { text: a, strong: false }
      ]
    : [
        { text: a, strong: false },
        { text: t, strong: true }
      ];

  return (
    <div
      className={cn("relative aspect-[9/16] overflow-hidden rounded-[18px] bg-black text-left shadow-[0_12px_40px_rgba(0,0,0,0.45)]", className)}
      style={{ filter: mono ? "grayscale(1) contrast(1.15)" : undefined }}
      aria-label="Макет ролика"
    >
      {coverUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={coverUrl}
          alt=""
          className={cn(
            "absolute inset-0 h-full w-full object-cover",
            st === "card" ? "scale-125 opacity-70 blur-xl" : ""
          )}
        />
      ) : (
        <div className="absolute inset-0 bg-gradient-to-b from-[#2a2f39] to-[#111318]" />
      )}

      {st === "card" ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-[7%] px-[11%]">
          <div className="aspect-square w-full overflow-hidden rounded-[6px] bg-omf-surface-2 shadow-[0_10px_30px_rgba(0,0,0,0.5)]">
            {coverUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={coverUrl} alt="" className="h-full w-full object-cover" />
            ) : null}
          </div>
          <div className="w-full text-center leading-tight text-white">
            {lines.map((l, i) => (
              <p
                key={i}
                className={cn("truncate", l.strong ? "text-[13px] font-bold tracking-[-0.01em]" : "text-[10.5px] opacity-80")}
              >
                {l.text}
              </p>
            ))}
            {tag ? (
              <p className="mx-auto mt-1.5 w-fit rounded-full border border-white/70 px-2 py-[1px] text-[8.5px] font-semibold tracking-[0.12em]">
                {tag}
              </p>
            ) : null}
          </div>
          <div className="flex gap-1" aria-hidden>
            {[0, 1, 2, 3, 4].map((i) => (
              <span key={i} className="h-[9px] w-[9px] rounded-full bg-white/55" />
            ))}
          </div>
        </div>
      ) : (
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-[8%] pb-[12%] pt-[30%] text-white">
          {tag ? (
            <p className="mb-1.5 w-fit rounded-full bg-white px-2 py-[1px] text-[8.5px] font-bold tracking-[0.12em] text-black">
              {tag}
            </p>
          ) : null}
          {lines.map((l, i) => (
            <p
              key={i}
              className={cn("truncate leading-tight", l.strong ? "text-[15px] font-bold tracking-[-0.02em]" : "text-[11px] opacity-85")}
            >
              {l.text}
            </p>
          ))}
        </div>
      )}

      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 mix-blend-overlay"
        style={{ backgroundImage: GRAIN, opacity: mono ? 0.55 : 0.25 }}
      />
    </div>
  );
}

/** Плеер трека: свой интерфейс, отрезки подсвечены на шкале, по шкале можно перемотать. */
export function TrackPlayer({
  audioRef,
  src,
  duration,
  ranges,
  filename,
  onAddHere,
  canAdd
}: {
  audioRef: RefObject<HTMLAudioElement | null>;
  src: string | null;
  duration: number | null;
  ranges: Array<{ start: number; end: number }>;
  filename: string | null;
  onAddHere: (sec: number) => void;
  canAdd: boolean;
}) {
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    const tick = () => setTime(a.currentTime);
    const on = () => setPlaying(true);
    const off = () => setPlaying(false);
    a.addEventListener("timeupdate", tick);
    a.addEventListener("play", on);
    a.addEventListener("pause", off);
    a.addEventListener("ended", off);
    return () => {
      a.removeEventListener("timeupdate", tick);
      a.removeEventListener("play", on);
      a.removeEventListener("pause", off);
      a.removeEventListener("ended", off);
    };
  }, [audioRef, src]);

  const total = duration && duration > 0 ? duration : 0;
  const pct = (sec: number) => (total ? Math.min(100, Math.max(0, (sec / total) * 100)) : 0);

  return (
    <div className="rounded-control border border-omf-line bg-omf-surface p-3">
      <div className="flex items-center gap-3">
        <button
          type="button"
          disabled={!src}
          aria-label={playing ? "Пауза" : "Слушать"}
          onClick={() => {
            const a = audioRef.current;
            if (!a) return;
            hapticMap.impactLight();
            if (a.paused) void a.play();
            else a.pause();
          }}
          className="omf-focus flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-omf-ultra text-omf-on-accent disabled:opacity-40"
        >
          {playing ? <Pause className="h-5 w-5" aria-hidden /> : <Play className="ml-0.5 h-5 w-5" aria-hidden />}
        </button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] text-omf-ink">{filename ?? "Трек"}</p>
          <p className="text-[12px] tabular-nums text-omf-graphite">
            {formatMinSec(Math.floor(time))} / {total ? formatMinSec(Math.floor(total)) : "—"}
          </p>
        </div>
        {canAdd ? (
          <button
            type="button"
            onClick={() => {
              hapticMap.impactLight();
              onAddHere(Math.floor(audioRef.current?.currentTime ?? 0));
            }}
            className="omf-focus shrink-0 rounded-full border border-omf-line-strong px-3 py-1.5 text-[13px] text-omf-ink"
          >
            + Отрезок отсюда
          </button>
        ) : null}
      </div>
      <div
        role="slider"
        tabIndex={0}
        aria-label="Позиция в треке"
        aria-valuemin={0}
        aria-valuemax={Math.floor(total)}
        aria-valuenow={Math.floor(time)}
        className="relative mt-3 h-8 cursor-pointer touch-none"
        onPointerDown={(e) => {
          const a = audioRef.current;
          if (!a || !total) return;
          const r = e.currentTarget.getBoundingClientRect();
          a.currentTime = Math.max(0, Math.min(total, ((e.clientX - r.left) / r.width) * total));
          setTime(a.currentTime);
        }}
        onKeyDown={(e) => {
          const a = audioRef.current;
          if (!a || !total) return;
          if (e.key === "ArrowRight") a.currentTime = Math.min(total, a.currentTime + 5);
          if (e.key === "ArrowLeft") a.currentTime = Math.max(0, a.currentTime - 5);
        }}
      >
        <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-omf-line" />
        <div className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-omf-ultra" style={{ width: `${pct(time)}%` }} />
        {ranges.map((r, i) => (
          <div
            key={i}
            className="absolute top-1/2 h-3 -translate-y-1/2 rounded-[3px] border border-[rgba(240,138,108,0.9)] bg-[rgba(240,138,108,0.3)]"
            style={{ left: `${pct(r.start)}%`, width: `${Math.max(1, pct(r.end) - pct(r.start))}%` }}
          />
        ))}
        <div
          className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow"
          style={{ left: `${pct(time)}%` }}
        />
      </div>
    </div>
  );
}
