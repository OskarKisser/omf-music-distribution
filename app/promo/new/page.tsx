"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import useSWR, { mutate as mutateSWR } from "swr";
import { AuthGuard } from "@/components/AuthGuard";
import { ScreenBack } from "@/components/ui/ScreenBack";
import { Skeleton } from "@/components/ui/LibrarySkeleton";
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
import { PromoFilesStep } from "@/features/promo/components/PromoFilesStep";
import { PromoLookStep } from "@/features/promo/components/PromoLookStep";
import { PromoOrderDone } from "@/features/promo/components/PromoOrderDone";
import { PromoReviewStep } from "@/features/promo/components/PromoReviewStep";
import { pickCover, pickTrack, snippetsFromRows, type SnippetDraft } from "@/features/promo/wizard";
import { hapticMap } from "@/lib/haptic-map";
import {
  PROMO_LIMITS,
  formatMinSec,
  isValidTagDate,
  parseMinSec,
  promoTagText,
  snippetError,
  type PromoMood,
  type PromoStyle,
  type PromoTagKind
} from "@/lib/promo/order";
import { SWR_LIST_OPTIONS } from "@/lib/swr-config";
import { cn } from "@/lib/utils";

const STEPS = ["Трек и обложка", "Как будет выглядеть", "Проверка"] as const;
const DEFAULT_SNIPPET_SEC = 15;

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
    return <PromoOrderDone orderId={done.id} manager={done.manager} preview={mockProps} />;
  }

  const uploading = coverPct != null || trackPct != null;

  return (
    <div className="mx-auto min-h-app w-full max-w-lg px-1 pb-10 pt-4 text-omf-ink">
      <div className="mb-4 flex items-center justify-between">
        <ScreenBack
          label={step === 0 ? "Промо" : "Назад"}
          onBack={() => {
            setError(null);
            audioRef.current?.pause();
            if (step === 0) router.push("/promo");
            else setStep((s) => s - 1);
          }}
        />
        <div className="ml-auto flex gap-1.5" aria-label={`Шаг ${step + 1} из ${STEPS.length}`}>
          {STEPS.map((s, i) => (
            <span
              key={s}
              className={cn("h-1.5 rounded-full transition-all", i === step ? "w-6 bg-omf-ultra" : i < step ? "w-1.5 bg-omf-ultra opacity-70" : "w-1.5 bg-omf-line-strong")}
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
        <Skeleton className="h-64 w-full rounded-[22px]" />
      ) : step === 0 ? (
        <PromoFilesStep
          order={order}
          coverSrc={coverSrc}
          coverPct={coverPct}
          trackSrc={trackSrc}
          trackPct={trackPct}
          duration={duration}
          audioRef={audioRef}
          snippets={snippets}
          parsedSnippets={parsedSnippets}
          playingIdx={playingIdx}
          setSnippets={setSnippets}
          onCover={(file) => void onCover(file)}
          onTrack={(file) => void onTrack(file)}
          onPlay={playSnippet}
          onAddAt={addSnippetAt}
        />
      ) : step === 1 ? (
        <PromoLookStep
          preview={mockProps}
          exampleUrl={exampleFor(style, mood)?.video_url}
          tagKind={tagKind}
          tagDate={tagDate}
          artistBelow={artistBelow}
          comment={comment}
          showComment={showComment}
          setStyle={setStyle}
          setMood={setMood}
          setArtist={setArtist}
          setTitle={setTitle}
          setTagKind={setTagKind}
          setTagDate={setTagDate}
          setArtistBelow={setArtistBelow}
          setComment={setComment}
          setShowComment={setShowComment}
        />
      ) : (
        <PromoReviewStep preview={mockProps} snippets={parsedSnippets} comment={comment} settings={settings} />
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

export default function PromoNewPage() {
  return (
    <AuthGuard>
      <PromoWizard />
    </AuthGuard>
  );
}
