"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ChevronLeft, ImagePlus, Music2, Pause, Play, Plus, X } from "lucide-react";
import useSWR, { mutate as mutateSWR } from "swr";
import { AuthGuard } from "@/components/AuthGuard";
import { WizardActionBar } from "@/features/release/createRelease/components/WizardActionBar";
import {
  fetchPromoCatalog,
  patchPromoOrder,
  readLocalAudioDuration,
  readLocalImageSize,
  startPromoOrder,
  submitPromoOrder,
  uploadPromoFile,
  type PromoOrder
} from "@/features/promo/api";
import { FieldLabel, PromoMock, Segmented, TrackPlayer } from "@/features/promo/components/PromoParts";
import { MOOD_INFO, STYLE_INFO, formatRub } from "@/features/promo/labels";
import { WIZARD_INPUT_CLASS } from "@/lib/glass-form-classes";
import { hapticMap } from "@/lib/haptic-map";
import { openTelegramChat } from "@/lib/open-smart-link";
import {
  PROMO_LIMITS,
  formatMinSec,
  isValidTagDate,
  parseMinSec,
  promoOrderPrice,
  promoTagText,
  snippetError,
  type PromoMood,
  type PromoSnippetRow,
  type PromoStyle,
  type PromoTagKind
} from "@/lib/promo/order";
import { SWR_LIST_OPTIONS } from "@/lib/swr-config";
import { cn } from "@/lib/utils";

const STEPS = ["Трек и обложка", "Как будет выглядеть", "Проверка"] as const;
const DEFAULT_SNIPPET_SEC = 15;

type SnippetDraft = { start: string; end: string };

function snippetsFromRows(rows: PromoSnippetRow[]): SnippetDraft[] {
  const list = [...rows].sort((a, b) => a.idx - b.idx).map((s) => ({ start: formatMinSec(s.start_sec), end: formatMinSec(s.end_sec) }));
  return list.length ? list : [{ start: "", end: "" }];
}

function UploadRing({ pct }: { pct: number }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-black/55 text-[15px] font-semibold tabular-nums text-white">
      {pct}%
    </div>
  );
}

const TIME_INPUT =
  "omf-focus h-11 w-[68px] rounded-[10px] border border-omf-line bg-omf-bg text-center text-[16px] tabular-nums text-omf-ink placeholder:text-omf-disabled";

function PromoWizard() {
  const router = useRouter();
  const catalog = useSWR("promo-catalog", fetchPromoCatalog, SWR_LIST_OPTIONS);
  const examples = catalog.data?.examples ?? [];
  const settings = catalog.data?.settings;

  const [order, setOrder] = useState<PromoOrder | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ id: number; manager: string | null } | null>(null);

  // Поля формы. Тексты не обрезаем: в ролик идут как ввёл клиент.
  const [style, setStyle] = useState<PromoStyle | null>(null);
  const [mood, setMood] = useState<PromoMood | null>(null);
  const [artist, setArtist] = useState("");
  const [title, setTitle] = useState("");
  const [tagKind, setTagKind] = useState<PromoTagKind | null>("out_now");
  const [tagDate, setTagDate] = useState("");
  const [artistBelow, setArtistBelow] = useState<boolean | null>(false);
  const [snippets, setSnippets] = useState<SnippetDraft[]>([{ start: "", end: "" }]);
  const [comment, setComment] = useState("");
  const [showComment, setShowComment] = useState(false);

  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [trackSrc, setTrackSrc] = useState<string | null>(null);
  // Обложка и трек грузятся параллельно, у каждого свой прогресс.
  const [coverPct, setCoverPct] = useState<number | null>(null);
  const [trackPct, setTrackPct] = useState<number | null>(null);

  const audioRef = useRef<HTMLAudioElement>(null);
  const stopAtRef = useRef<number | null>(null);
  const [playingIdx, setPlayingIdx] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    startPromoOrder()
      .then(({ order: o, snippets: rows }) => {
        if (!alive) return;
        setOrder(o);
        setStyle(o.style);
        setMood(o.mood);
        setArtist(o.artist ?? "");
        setTitle(o.title ?? "");
        if (o.tag_kind) setTagKind(o.tag_kind);
        setTagDate(o.tag_date ?? "");
        if (o.artist_below != null) setArtistBelow(o.artist_below);
        setComment(o.comment ?? "");
        setShowComment(Boolean(o.comment));
        setSnippets(snippetsFromRows(rows));
        setCoverPreview(o.cover_url);
        setTrackSrc(o.track_url);
      })
      .catch((e: unknown) => alive && setLoadError(e instanceof Error ? e.message : "Не удалось начать заказ."));
    return () => {
      alive = false;
    };
  }, []);

  const duration = order?.track_duration_sec == null ? null : Number(order.track_duration_sec);

  const parsedSnippets = useMemo(
    () =>
      snippets.map((s) => {
        const startSec = parseMinSec(s.start);
        const endSec = parseMinSec(s.end);
        const err =
          startSec == null || endSec == null
            ? "Укажите начало и конец, например 0:51 и 1:07."
            : snippetError({ startSec, endSec }, duration);
        return { startSec, endSec, err };
      }),
    [snippets, duration]
  );

  const exampleFor = (st: PromoStyle | null, md: PromoMood | null) =>
    examples.find((e) => e.style === st && e.mood === md) ?? examples.find((e) => e.style === st);

  function stepProblem(): string | null {
    if (step === 0) {
      if (!order?.cover_url) return coverPct != null ? "Дождитесь загрузки обложки." : "Загрузите обложку.";
      if (!order?.track_url) return trackPct != null ? "Дождитесь загрузки трека." : "Загрузите трек.";
      const i = parsedSnippets.findIndex((s) => s.err);
      return i >= 0 ? `Отрезок ${i + 1}: ${parsedSnippets[i].err}` : null;
    }
    if (step === 1) {
      if (!style) return "Выберите стиль.";
      if (!mood) return "Выберите настроение.";
      if (!artist.trim()) return "Укажите ник артиста.";
      if (!title.trim()) return "Укажите название трека.";
      if (!tagKind) return "Выберите подпись.";
      if (tagKind === "date" && !isValidTagDate(tagDate)) return "Дата релиза в формате ДД.ММ, например 12.12.";
      if (artistBelow == null) return "Выберите порядок ника и названия.";
      return comment.length > PROMO_LIMITS.maxComment ? `Комментарий: не больше ${PROMO_LIMITS.maxComment} символов.` : null;
    }
    return null;
  }

  async function saveStep(): Promise<void> {
    if (!order) return;
    if (step === 0) {
      setOrder(
        await patchPromoOrder(order.id, {
          snippets: parsedSnippets.map((s) => ({ startSec: s.startSec as number, endSec: s.endSec as number }))
        })
      );
    }
    if (step === 1) {
      setOrder(
        await patchPromoOrder(order.id, {
          style,
          mood,
          artist,
          title,
          tag_kind: tagKind,
          tag_date: tagKind === "date" ? tagDate : null,
          artist_below: artistBelow,
          comment
        })
      );
    }
  }

  async function next() {
    const problem = stepProblem();
    if (problem) {
      hapticMap.notificationError();
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await saveStep();
      audioRef.current?.pause();
      hapticMap.impactLight();
      setStep((s) => Math.min(s + 1, STEPS.length - 1));
      window.scrollTo({ top: 0 });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось сохранить.");
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (!order) return;
    setBusy(true);
    setError(null);
    try {
      const r = await submitPromoOrder(order.id);
      hapticMap.notificationSuccess();
      // «Мои заказы» должны сразу показать новый заказ, а не черновик из кэша.
      void mutateSWR("promo-orders");
      setDone({ id: r.order.id, manager: r.managerUsername ?? settings?.manager_username ?? null });
    } catch (e) {
      hapticMap.notificationError();
      setError(e instanceof Error ? e.message : "Не удалось оформить заказ.");
    } finally {
      setBusy(false);
    }
  }

  async function onCover(file: File) {
    if (!order) return;
    setError(null);
    const size = await readLocalImageSize(file);
    if (size && (size.width !== size.height || size.width < PROMO_LIMITS.minCoverPx)) {
      hapticMap.notificationError();
      setError(`Обложка ${size.width}×${size.height}. Нужен квадрат от 1500×1500, лучше 3000×3000.`);
      return;
    }
    setCoverPreview(URL.createObjectURL(file));
    setCoverPct(0);
    try {
      const o = await uploadPromoFile(order.id, "cover", file, size ?? {}, setCoverPct);
      setOrder((prev) => (prev ? { ...prev, ...pickCover(o) } : o));
      hapticMap.notificationSuccess();
    } catch (e) {
      setCoverPreview(order.cover_url);
      setError(e instanceof Error ? e.message : "Не удалось загрузить обложку.");
    } finally {
      setCoverPct(null);
    }
  }

  async function onTrack(file: File) {
    if (!order) return;
    setError(null);
    const dur = await readLocalAudioDuration(file);
    if (!dur) {
      hapticMap.notificationError();
      setError("Не удалось прочитать трек. Нужен WAV или MP3.");
      return;
    }
    setTrackSrc(URL.createObjectURL(file));
    setTrackPct(0);
    try {
      const o = await uploadPromoFile(order.id, "track", file, { durationSec: dur }, setTrackPct);
      setOrder((prev) => (prev ? { ...prev, ...pickTrack(o) } : o));
      hapticMap.notificationSuccess();
    } catch (e) {
      setTrackSrc(order.track_url);
      setError(e instanceof Error ? e.message : "Не удалось загрузить трек.");
    } finally {
      setTrackPct(null);
    }
  }

  function playSnippet(i: number) {
    const a = audioRef.current;
    const s = parsedSnippets[i];
    if (!a || s.startSec == null || s.endSec == null) return;
    if (playingIdx === i) {
      a.pause();
      return;
    }
    hapticMap.impactLight();
    stopAtRef.current = s.endSec;
    a.currentTime = s.startSec;
    void a.play();
    setPlayingIdx(i);
  }

  /** «+ Отрезок отсюда»: заполняем первый пустой отрезок или добавляем новый, по 15 секунд. */
  function addSnippetAt(sec: number) {
    const max = duration != null ? Math.floor(duration) : null;
    const start = max != null ? Math.min(sec, Math.max(0, max - PROMO_LIMITS.minSnippetSec)) : sec;
    const end = max != null ? Math.min(start + DEFAULT_SNIPPET_SEC, max) : start + DEFAULT_SNIPPET_SEC;
    const draft = { start: formatMinSec(start), end: formatMinSec(end) };
    setError(null);
    setSnippets((list) => {
      const empty = list.findIndex((x) => !x.start && !x.end);
      if (empty >= 0) return list.map((x, j) => (j === empty ? draft : x));
      return list.length < PROMO_LIMITS.maxSnippets ? [...list, draft] : list;
    });
  }

  if (loadError) {
    return (
      <div className="mx-auto max-w-lg px-1 pt-10">
        <p className="text-[15px] text-omf-red">{loadError}</p>
        <Link href="/promo" className="omf-btn-secondary mt-4 w-full">
          Назад
        </Link>
      </div>
    );
  }

  const tagText = promoTagText(tagKind, tagDate);
  const validSnippetCount = parsedSnippets.filter((s) => !s.err).length;
  const coverSrc = coverPreview ?? order?.cover_url ?? null;
  const mockProps = {
    coverUrl: coverSrc,
    artist,
    title,
    tag: tagText,
    artistBelow: artistBelow === true,
    style,
    mood
  };

  if (done) {
    return (
      <div className="mx-auto flex min-h-app max-w-lg flex-col items-center px-1 pt-8 text-center text-omf-ink">
        <PromoMock {...mockProps} className="w-[46%] max-w-[190px] rotate-[-3deg]" />
        <p className="mt-7 text-[13px] text-omf-graphite">Заказ промо #{done.id}</p>
        <h1 className="mt-1 text-[32px] font-bold leading-[0.95] tracking-[-0.05em]">Заказ оформлен</h1>
        <p className="mt-3 max-w-[320px] text-[15px] leading-relaxed text-omf-graphite">
          Осталось оплатить. Напишите менеджеру: сообщение с номером заказа уже готово.
        </p>
        <div className="mt-6 flex w-full flex-col gap-2">
          {done.manager ? (
            <button
              type="button"
              className="omf-btn-primary w-full"
              onClick={() => {
                hapticMap.impactLight();
                openTelegramChat(done.manager as string, `Заказ промо #${done.id}`);
              }}
            >
              Написать менеджеру
            </button>
          ) : (
            <p className="text-[14px] text-omf-graphite">Менеджер напишет вам в Telegram.</p>
          )}
          <Link href="/promo?view=orders" className="omf-btn-secondary w-full">
            Мои заказы
          </Link>
        </div>
      </div>
    );
  }

  const uploading = coverPct != null || trackPct != null;

  return (
    <div className="mx-auto min-h-app w-full max-w-lg px-1 pb-10 pt-4 text-omf-ink">
      <div className="mb-4 flex items-center justify-between">
        <button
          type="button"
          className="omf-focus -ml-1 flex items-center gap-1 rounded-control px-1 py-1 text-[15px] text-omf-graphite"
          onClick={() => {
            setError(null);
            audioRef.current?.pause();
            if (step === 0) router.push("/promo");
            else setStep((s) => s - 1);
          }}
        >
          <ChevronLeft className="h-5 w-5" aria-hidden />
          {step === 0 ? "Промо" : "Назад"}
        </button>
        <div className="flex gap-1.5" aria-label={`Шаг ${step + 1} из ${STEPS.length}`}>
          {STEPS.map((s, i) => (
            <span
              key={s}
              className={cn("h-1.5 rounded-full transition-all", i === step ? "w-6 bg-omf-ultra" : i < step ? "w-1.5 bg-omf-ultra" : "w-1.5 bg-omf-line-strong")}
            />
          ))}
        </div>
      </div>
      <h1 className="mb-5 text-[28px] font-bold leading-none tracking-[-0.04em]">{STEPS[step]}</h1>

      {/* Плеер живёт вне шагов: трек не прерывается и не грузится заново. */}
      <audio
        ref={audioRef}
        src={trackSrc ?? undefined}
        preload="metadata"
        onTimeUpdate={(e) => {
          const stopAt = stopAtRef.current;
          if (stopAt != null && e.currentTarget.currentTime >= stopAt) {
            e.currentTarget.pause();
            stopAtRef.current = null;
          }
        }}
        onPause={() => {
          stopAtRef.current = null;
          setPlayingIdx(null);
        }}
      />

      {!order ? (
        <div className="h-64 animate-pulse rounded-control bg-omf-surface" />
      ) : step === 0 ? (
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
                  if (f) void onCover(f);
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
                    if (f) void onTrack(f);
                  }}
                />
                {trackPct != null ? (
                  <span
                    aria-hidden
                    className="absolute inset-y-0 left-0 bg-[rgba(47,63,224,0.25)] transition-[width]"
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
              onAddHere={addSnippetAt}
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
                  <div key={i} className="rounded-control border border-omf-line bg-omf-surface px-3 py-2.5">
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
                          onClick={() => playSnippet(i)}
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
                  className="omf-focus flex h-11 items-center justify-center gap-1.5 rounded-control border border-dashed border-omf-line-strong text-[14px] text-omf-graphite"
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
      ) : step === 1 ? (
        <section className="flex flex-col gap-5">
          <div className="flex gap-4">
            <PromoMock {...mockProps} className="w-[40%] max-w-[170px] shrink-0" />
            <div className="flex min-w-0 flex-1 flex-col gap-4">
              <div>
                <FieldLabel>Стиль</FieldLabel>
                <Segmented
                  label="Стиль"
                  value={style}
                  onChange={setStyle}
                  options={[
                    ["story", STYLE_INFO.story.title],
                    ["card", STYLE_INFO.card.title]
                  ]}
                />
                {style ? <p className="mt-1.5 text-[12px] leading-snug text-omf-graphite">{STYLE_INFO[style].text}</p> : null}
              </div>
              <div>
                <FieldLabel>Настроение</FieldLabel>
                <Segmented
                  label="Настроение"
                  value={mood}
                  onChange={setMood}
                  options={[
                    ["energetic", "Энергия"],
                    ["lyrical", "Лирика"]
                  ]}
                />
                {mood ? <p className="mt-1.5 text-[12px] leading-snug text-omf-graphite">{MOOD_INFO[mood].text}</p> : null}
              </div>
              {exampleFor(style, mood) ? (
                <a
                  href={exampleFor(style, mood)?.video_url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[13px] text-omf-ultra-text"
                >
                  Смотреть пример →
                </a>
              ) : null}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label>
              <FieldLabel>Ник артиста</FieldLabel>
              <input
                className={WIZARD_INPUT_CLASS}
                value={artist}
                maxLength={PROMO_LIMITS.maxArtist}
                placeholder="Как в ролике"
                onChange={(e) => setArtist(e.target.value)}
                autoComplete="off"
              />
            </label>
            <label>
              <FieldLabel>Название</FieldLabel>
              <input
                className={WIZARD_INPUT_CLASS}
                value={title}
                maxLength={PROMO_LIMITS.maxTitle}
                placeholder="Как в ролике"
                onChange={(e) => setTitle(e.target.value)}
                autoComplete="off"
              />
            </label>
          </div>
          <p className="-mt-3 text-[12px] text-omf-faint">Пишите как в ролике: регистр и буквы сохраняем.</p>

          <div>
            <FieldLabel>Подпись</FieldLabel>
            <Segmented
              label="Подпись"
              value={tagKind}
              onChange={setTagKind}
              options={[
                ["out_now", "OUT NOW"],
                ["date", "Дата"],
                ["none", "Без"]
              ]}
            />
            {tagKind === "date" ? (
              <input
                className={cn(WIZARD_INPUT_CLASS, "mt-2")}
                value={tagDate}
                inputMode="decimal"
                placeholder="ДД.ММ, например 12.12"
                maxLength={5}
                onChange={(e) => setTagDate(e.target.value.replace(/[^\d.]/g, ""))}
              />
            ) : null}
          </div>

          <div>
            <FieldLabel>Что сверху</FieldLabel>
            <Segmented
              label="Порядок ника и названия"
              value={artistBelow}
              onChange={setArtistBelow}
              options={[
                [false, "Ник"],
                [true, "Название"]
              ]}
            />
          </div>

          {showComment ? (
            <label>
              <FieldLabel aside={`${comment.length} / ${PROMO_LIMITS.maxComment}`}>Комментарий</FieldLabel>
              <textarea
                className={cn(WIZARD_INPUT_CLASS, "min-h-[96px] resize-none py-3")}
                value={comment}
                maxLength={PROMO_LIMITS.maxComment}
                placeholder="Что важно на обложке, где в треке главный момент"
                onChange={(e) => setComment(e.target.value)}
              />
            </label>
          ) : (
            <button
              type="button"
              className="omf-focus -mt-1 flex w-fit items-center gap-1 text-[14px] text-omf-ultra-text"
              onClick={() => setShowComment(true)}
            >
              <Plus className="h-4 w-4" aria-hidden /> Комментарий для монтажёра
            </button>
          )}
        </section>
      ) : (
        <section className="flex flex-col items-center">
          <div className="relative flex w-full justify-center py-2">
            <div
              aria-hidden
              className="absolute inset-x-10 top-10 bottom-4 rounded-full opacity-40 blur-3xl"
              style={{
                background: coverSrc ? `center / cover url(${JSON.stringify(coverSrc)})` : "rgba(47,63,224,0.35)"
              }}
            />
            {snippets.length > 1 ? (
              <PromoMock {...mockProps} className="absolute top-2 w-[44%] max-w-[200px] translate-x-[22%] rotate-[6deg] opacity-70" />
            ) : null}
            <PromoMock {...mockProps} className="relative w-[48%] max-w-[210px] -rotate-[2deg]" />
          </div>

          <p className="mt-6 text-center text-[13px] text-omf-graphite">
            {style ? STYLE_INFO[style].title : ""} · {mood ? MOOD_INFO[mood].title : ""} · {validSnippetCount}{" "}
            {validSnippetCount === 1 ? "ролик" : validSnippetCount < 5 ? "ролика" : "роликов"}
          </p>
          <div className="mt-3 flex flex-wrap justify-center gap-1.5">
            {parsedSnippets.map((p, i) => (
              <span key={i} className="rounded-full border border-omf-line bg-omf-surface px-3 py-1 text-[13px] tabular-nums">
                {formatMinSec(p.startSec ?? 0)}–{formatMinSec(p.endSec ?? 0)}
              </span>
            ))}
          </div>
          {comment.trim() ? (
            <p className="mt-3 max-w-full break-words text-center text-[13px] text-omf-graphite">«{comment.trim()}»</p>
          ) : null}

          {settings && settings.price_rub > 0 ? (
            <div className="mt-6 w-full rounded-control border border-omf-line bg-omf-surface px-4 py-3.5">
              <div className="flex items-baseline justify-between">
                <span className="text-[14px] text-omf-graphite">
                  {settings.price_mode === "per_video" ? `${validSnippetCount} × ${formatRub(settings.price_rub)}` : "За заказ"}
                </span>
                <span className="text-[26px] font-bold tracking-[-0.03em]">
                  {formatRub(promoOrderPrice(settings.price_rub, settings.price_mode, validSnippetCount))}
                </span>
              </div>
              <p className="mt-1 text-[12.5px] text-omf-graphite">Оплата лично у менеджера после оформления.</p>
            </div>
          ) : null}
        </section>
      )}

      {error ? (
        <p role="alert" className="mt-4 text-[14px] text-omf-red">
          {error}
        </p>
      ) : null}

      {order ? (
        <WizardActionBar>
          {step < STEPS.length - 1 ? (
            <button type="button" className="omf-btn-primary w-full" disabled={busy} onClick={() => void next()}>
              {busy ? "Сохраняем…" : uploading && step === 0 ? "Дальше (идёт загрузка…)" : "Дальше"}
            </button>
          ) : (
            <button type="button" className="omf-btn-primary w-full" disabled={busy} onClick={() => void submit()}>
              {busy ? "Оформляем…" : "Оформить заказ"}
            </button>
          )}
        </WizardActionBar>
      ) : null}
    </div>
  );
}

/** Ответ загрузки обложки и трека приходит целым заказом; при параллельной загрузке берём только своё. */
function pickCover(o: PromoOrder): Partial<PromoOrder> {
  return {
    cover_url: o.cover_url,
    cover_filename: o.cover_filename,
    cover_mime: o.cover_mime,
    cover_bytes: o.cover_bytes,
    cover_width: o.cover_width,
    cover_height: o.cover_height
  };
}

function pickTrack(o: PromoOrder): Partial<PromoOrder> {
  return {
    track_url: o.track_url,
    track_filename: o.track_filename,
    track_mime: o.track_mime,
    track_bytes: o.track_bytes,
    track_duration_sec: o.track_duration_sec
  };
}

export default function PromoNewPage() {
  return (
    <AuthGuard>
      <PromoWizard />
    </AuthGuard>
  );
}
