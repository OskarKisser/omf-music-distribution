"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, Pause, Play, Plus, Trash2 } from "lucide-react";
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
  type PromoExample,
  type PromoOrder
} from "@/features/promo/api";
import { OptionCard } from "@/features/promo/components/OptionCard";
import { MOOD_INFO, STYLE_INFO, formatRub } from "@/features/promo/labels";
import { WIZARD_FIELD_LABEL_CLASS, WIZARD_INPUT_CLASS } from "@/lib/glass-form-classes";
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

const STEPS = ["Стиль", "Настроение", "Обложка", "Трек", "Тексты", "Отрезки", "Комментарий", "Проверка"] as const;

type SnippetDraft = { start: string; end: string };

function snippetsFromRows(rows: PromoSnippetRow[]): SnippetDraft[] {
  const list = [...rows].sort((a, b) => a.idx - b.idx).map((s) => ({ start: formatMinSec(s.start_sec), end: formatMinSec(s.end_sec) }));
  return list.length ? list : [{ start: "", end: "" }];
}

function SectionTitle({ children, hint }: { children: string; hint?: string }) {
  return (
    <div className="mb-4">
      <h2 className="text-[24px] font-bold tracking-[-0.03em] text-omf-ink">{children}</h2>
      {hint ? <p className="mt-1.5 text-[14px] leading-relaxed text-omf-graphite">{hint}</p> : null}
    </div>
  );
}

function ExamplePreview({ ex }: { ex: PromoExample | undefined }) {
  if (!ex) return null;
  return (
    <video
      src={ex.video_url}
      poster={ex.poster_url ?? undefined}
      className="aspect-[9/16] w-full bg-omf-bg object-cover"
      muted
      loop
      playsInline
      autoPlay
      preload="metadata"
    />
  );
}

function ProgressBar({ percent }: { percent: number }) {
  return (
    <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-omf-line" aria-label={`Загрузка ${percent}%`}>
      <div className="h-full rounded-full bg-omf-ultra transition-[width]" style={{ width: `${percent}%` }} />
    </div>
  );
}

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
  const [tagKind, setTagKind] = useState<PromoTagKind | null>(null);
  const [tagDate, setTagDate] = useState("");
  const [artistBelow, setArtistBelow] = useState<boolean | null>(null);
  const [snippets, setSnippets] = useState<SnippetDraft[]>([{ start: "", end: "" }]);
  const [comment, setComment] = useState("");

  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [trackSrc, setTrackSrc] = useState<string | null>(null);
  const [uploadPct, setUploadPct] = useState<number | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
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
        setTagKind(o.tag_kind);
        setTagDate(o.tag_date ?? "");
        setArtistBelow(o.artist_below);
        setComment(o.comment ?? "");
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
            ? "Укажите начало и конец в формате м:сс, например 0:51."
            : snippetError({ startSec, endSec }, duration);
        return { startSec, endSec, err };
      }),
    [snippets, duration]
  );

  const pickExample = (st: PromoStyle, md?: PromoMood) =>
    examples.find((e) => e.style === st && (!md || e.mood === md)) ?? (md ? undefined : examples.find((e) => e.style === st));

  /** Проверка текущего шага перед «Дальше». Возвращает текст ошибки или null. */
  function stepProblem(): string | null {
    switch (step) {
      case 0:
        return style ? null : "Выберите стиль.";
      case 1:
        return mood ? null : "Выберите настроение.";
      case 2:
        return order?.cover_url ? null : "Загрузите обложку.";
      case 3:
        return order?.track_url ? null : "Загрузите трек.";
      case 4:
        if (!artist.trim()) return "Укажите ник артиста.";
        if (!title.trim()) return "Укажите название трека.";
        if (!tagKind) return "Выберите подпись.";
        if (tagKind === "date" && !isValidTagDate(tagDate)) return "Дата релиза в формате ДД.ММ, например 12.12.";
        if (artistBelow == null) return "Выберите порядок ника и названия.";
        return null;
      case 5: {
        const i = parsedSnippets.findIndex((s) => s.err);
        return i >= 0 ? `Отрезок ${i + 1}: ${parsedSnippets[i].err}` : null;
      }
      case 6:
        return comment.length > PROMO_LIMITS.maxComment ? `Не больше ${PROMO_LIMITS.maxComment} символов.` : null;
      default:
        return null;
    }
  }

  /** Сохранить поля шага на сервер. */
  async function saveStep(): Promise<void> {
    if (!order) return;
    let patch: Parameters<typeof patchPromoOrder>[1] | null = null;
    if (step === 0) patch = { style };
    if (step === 1) patch = { mood };
    if (step === 4) {
      patch = {
        artist,
        title,
        tag_kind: tagKind,
        tag_date: tagKind === "date" ? tagDate : null,
        artist_below: artistBelow
      };
    }
    if (step === 5) {
      patch = { snippets: parsedSnippets.map((s) => ({ startSec: s.startSec as number, endSec: s.endSec as number })) };
    }
    if (step === 6) patch = { comment };
    if (patch) setOrder(await patchPromoOrder(order.id, patch));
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
      setError(`Обложка ${size.width}×${size.height}. Нужен квадрат от 1500×1500, лучше 3000×3000.`);
      return;
    }
    const local = URL.createObjectURL(file);
    setCoverPreview(local);
    setUploadPct(0);
    try {
      setOrder(await uploadPromoFile(order.id, "cover", file, size ?? {}, setUploadPct));
    } catch (e) {
      setCoverPreview(order.cover_url);
      setError(e instanceof Error ? e.message : "Не удалось загрузить обложку.");
    } finally {
      setUploadPct(null);
    }
  }

  async function onTrack(file: File) {
    if (!order) return;
    setError(null);
    const dur = await readLocalAudioDuration(file);
    if (!dur) {
      setError("Не удалось прочитать трек. Нужен WAV или MP3.");
      return;
    }
    const local = URL.createObjectURL(file);
    setTrackSrc(local);
    setUploadPct(0);
    try {
      setOrder(await uploadPromoFile(order.id, "track", file, { durationSec: dur }, setUploadPct));
    } catch (e) {
      setTrackSrc(order.track_url);
      setError(e instanceof Error ? e.message : "Не удалось загрузить трек.");
    } finally {
      setUploadPct(null);
    }
  }

  function playSnippet(i: number) {
    const a = audioRef.current;
    const s = parsedSnippets[i];
    if (!a || s.startSec == null || s.endSec == null) return;
    if (playingIdx === i) {
      a.pause();
      setPlayingIdx(null);
      return;
    }
    hapticMap.impactLight();
    stopAtRef.current = s.endSec;
    a.currentTime = s.startSec;
    void a.play();
    setPlayingIdx(i);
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

  if (done) {
    return (
      <div className="mx-auto flex min-h-app max-w-lg flex-col px-1 pt-10 text-omf-ink">
        <p className="text-[13px] text-omf-graphite">Заказ промо #{done.id}</p>
        <h1 className="mt-1 text-[34px] font-bold leading-[0.95] tracking-[-0.05em]">Заказ оформлен</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-omf-graphite">
          Оплата и детали — в личном чате. Напишите менеджеру, сообщение с номером заказа уже готово.
        </p>
        <div className="mt-6 flex flex-col gap-2">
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

  const tagText = promoTagText(tagKind, tagDate);
  const validSnippetCount = parsedSnippets.filter((s) => !s.err).length;

  return (
    <div className="mx-auto min-h-app w-full max-w-lg px-1 pb-10 pt-4 text-omf-ink">
      <div className="mb-5 flex items-center justify-between">
        <button
          type="button"
          className="omf-focus -ml-1 flex items-center gap-1 rounded-control px-1 py-1 text-[15px] text-omf-graphite"
          onClick={() => {
            setError(null);
            if (step === 0) router.push("/promo");
            else setStep((s) => s - 1);
          }}
        >
          <ChevronLeft className="h-5 w-5" aria-hidden />
          Назад
        </button>
        <span className="text-[13px] text-omf-graphite">
          Шаг {step + 1} из {STEPS.length}
        </span>
      </div>
      <div className="mb-6 flex gap-1" aria-hidden>
        {STEPS.map((s, i) => (
          <span key={s} className={cn("h-1 flex-1 rounded-full", i <= step ? "bg-omf-ultra" : "bg-omf-line")} />
        ))}
      </div>

      {!order ? (
        <div className="h-64 animate-pulse rounded-control bg-omf-surface" />
      ) : step === 0 ? (
        <section>
          <SectionTitle hint="Оба стиля утверждены и отработаны. Выберите, что ближе треку.">Стиль</SectionTitle>
          <div role="radiogroup" className="grid grid-cols-2 gap-2.5">
            {(["story", "card"] as const).map((st) => (
              <OptionCard
                key={st}
                selected={style === st}
                onSelect={() => setStyle(st)}
                title={STYLE_INFO[st].title}
                text={STYLE_INFO[st].text}
                media={<ExamplePreview ex={pickExample(st)} />}
              />
            ))}
          </div>
        </section>
      ) : step === 1 ? (
        <section>
          <SectionTitle hint="Цвет, зерно и движение под характер трека.">Настроение</SectionTitle>
          <div role="radiogroup" className="grid grid-cols-2 gap-2.5">
            {(["energetic", "lyrical"] as const).map((md) => (
              <OptionCard
                key={md}
                selected={mood === md}
                onSelect={() => setMood(md)}
                title={MOOD_INFO[md].title}
                text={MOOD_INFO[md].text}
                media={<ExamplePreview ex={style ? pickExample(style, md) : undefined} />}
              />
            ))}
          </div>
        </section>
      ) : step === 2 ? (
        <section>
          <SectionTitle hint="JPG или PNG, квадрат от 1500×1500. Рекомендуем 3000×3000. Файл не пережимаем.">
            Обложка
          </SectionTitle>
          <label className="omf-focus block cursor-pointer">
            <input
              type="file"
              accept="image/jpeg,image/png,.jpg,.jpeg,.png"
              className="sr-only"
              disabled={uploadPct != null}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void onCover(f);
              }}
            />
            {coverPreview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={coverPreview} alt="Обложка" className="aspect-square w-full rounded-control object-cover" />
            ) : (
              <span className="flex aspect-square w-full items-center justify-center rounded-control border border-dashed border-omf-line-strong bg-omf-surface text-[15px] text-omf-graphite">
                Выбрать обложку
              </span>
            )}
          </label>
          {uploadPct != null ? <ProgressBar percent={uploadPct} /> : null}
          {order.cover_url && uploadPct == null ? (
            <p className="mt-2 text-[13px] text-omf-graphite">
              {order.cover_width}×{order.cover_height} · нажмите на обложку, чтобы заменить
            </p>
          ) : null}
        </section>
      ) : step === 3 ? (
        <section>
          <SectionTitle hint="WAV или MP3, до 150 МБ. Звук не трогаем: в работу идёт ваш файл как есть.">Трек</SectionTitle>
          <label className="omf-focus flex min-h-[52px] cursor-pointer items-center justify-center rounded-control border border-dashed border-omf-line-strong bg-omf-surface px-4 text-[15px] text-omf-ink">
            <input
              type="file"
              accept="audio/wav,audio/x-wav,audio/mpeg,.wav,.mp3"
              className="sr-only"
              disabled={uploadPct != null}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void onTrack(f);
              }}
            />
            {order.track_url ? "Заменить трек" : "Выбрать трек"}
          </label>
          {uploadPct != null ? <ProgressBar percent={uploadPct} /> : null}
          {order.track_url && uploadPct == null ? (
            <p className="mt-3 truncate text-[13px] text-omf-graphite">
              {order.track_filename} · {duration != null ? formatMinSec(duration) : ""}
            </p>
          ) : null}
          {trackSrc ? <audio src={trackSrc} controls preload="metadata" className="mt-3 w-full" /> : null}
        </section>
      ) : step === 4 ? (
        <section className="flex flex-col gap-5">
          <SectionTitle hint="Пишите так, как должно быть в ролике: регистр и буквы сохраняем.">Тексты</SectionTitle>
          <label className="flex flex-col gap-1.5">
            <span className={WIZARD_FIELD_LABEL_CLASS}>Ник артиста</span>
            <input
              className={WIZARD_INPUT_CLASS}
              value={artist}
              maxLength={PROMO_LIMITS.maxArtist}
              onChange={(e) => setArtist(e.target.value)}
              autoComplete="off"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className={WIZARD_FIELD_LABEL_CLASS}>Название трека</span>
            <input
              className={WIZARD_INPUT_CLASS}
              value={title}
              maxLength={PROMO_LIMITS.maxTitle}
              onChange={(e) => setTitle(e.target.value)}
              autoComplete="off"
            />
          </label>
          <div className="flex flex-col gap-1.5">
            <span className={WIZARD_FIELD_LABEL_CLASS}>Подпись</span>
            <div role="radiogroup" className="grid grid-cols-3 gap-2">
              {(
                [
                  ["out_now", "OUT NOW"],
                  ["date", "Дата релиза"],
                  ["none", "Без подписи"]
                ] as const
              ).map(([k, label]) => (
                <OptionCard key={k} compact selected={tagKind === k} onSelect={() => setTagKind(k)} title={label} />
              ))}
            </div>
            {tagKind === "date" ? (
              <input
                className={cn(WIZARD_INPUT_CLASS, "mt-1")}
                value={tagDate}
                inputMode="decimal"
                placeholder="ДД.ММ, например 12.12"
                maxLength={5}
                onChange={(e) => setTagDate(e.target.value.replace(/[^\d.]/g, ""))}
              />
            ) : null}
          </div>
          <div className="flex flex-col gap-1.5">
            <span className={WIZARD_FIELD_LABEL_CLASS}>Порядок</span>
            <div role="radiogroup" className="grid grid-cols-2 gap-2">
              <OptionCard compact selected={artistBelow === false} onSelect={() => setArtistBelow(false)} title="Ник над названием" />
              <OptionCard compact selected={artistBelow === true} onSelect={() => setArtistBelow(true)} title="Название, ник под ним" />
            </div>
          </div>
        </section>
      ) : step === 5 ? (
        <section>
          <SectionTitle
            hint={`Каждый отрезок — отдельный ролик, от ${PROMO_LIMITS.minSnippetSec} до ${PROMO_LIMITS.maxSnippetSec} секунд. Формат м:сс.${
              duration != null ? ` Длина трека ${formatMinSec(duration)}.` : ""
            }`}
          >
            Отрезки
          </SectionTitle>
          <audio
            ref={audioRef}
            src={trackSrc ?? undefined}
            preload="metadata"
            onTimeUpdate={(e) => {
              const stopAt = stopAtRef.current;
              if (stopAt != null && e.currentTarget.currentTime >= stopAt) {
                e.currentTarget.pause();
                stopAtRef.current = null;
                setPlayingIdx(null);
              }
            }}
            onPause={() => setPlayingIdx(null)}
          />
          <div className="flex flex-col gap-3">
            {snippets.map((s, i) => {
              const p = parsedSnippets[i];
              const touched = s.start !== "" && s.end !== "";
              return (
                <div key={i} className="rounded-control border border-omf-line bg-omf-surface p-3">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-[14px] font-semibold text-omf-ink">Отрезок {i + 1}</span>
                    {snippets.length > 1 ? (
                      <button
                        type="button"
                        aria-label={`Удалить отрезок ${i + 1}`}
                        className="omf-focus rounded-control p-1.5 text-omf-graphite"
                        onClick={() => setSnippets((list) => list.filter((_, j) => j !== i))}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden />
                      </button>
                    ) : null}
                  </div>
                  <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
                    {(["start", "end"] as const).map((field) => (
                      <label key={field} className="flex flex-col gap-1">
                        <span className={WIZARD_FIELD_LABEL_CLASS}>{field === "start" ? "Начало" : "Конец"}</span>
                        <input
                          className={WIZARD_INPUT_CLASS}
                          value={s[field]}
                          inputMode="decimal"
                          placeholder={field === "start" ? "0:51" : "1:07"}
                          maxLength={5}
                          onChange={(e) => {
                            const v = e.target.value.replace(/[^\d:]/g, "");
                            setSnippets((list) => list.map((x, j) => (j === i ? { ...x, [field]: v } : x)));
                          }}
                        />
                      </label>
                    ))}
                    <button
                      type="button"
                      disabled={!!p.err || !trackSrc}
                      onClick={() => playSnippet(i)}
                      aria-label={playingIdx === i ? "Остановить" : "Прослушать отрезок"}
                      className="omf-focus flex h-[52px] w-[52px] items-center justify-center rounded-control border border-omf-line bg-omf-bg text-omf-ink disabled:opacity-40"
                    >
                      {playingIdx === i ? <Pause className="h-5 w-5" aria-hidden /> : <Play className="h-5 w-5" aria-hidden />}
                    </button>
                  </div>
                  {touched && p.err ? <p className="mt-2 text-[13px] text-omf-red">{p.err}</p> : null}
                  {!p.err && p.startSec != null && p.endSec != null ? (
                    <p className="mt-2 text-[13px] text-omf-graphite">{p.endSec - p.startSec} сек</p>
                  ) : null}
                </div>
              );
            })}
            {snippets.length < PROMO_LIMITS.maxSnippets ? (
              <button
                type="button"
                className="omf-btn-secondary w-full"
                onClick={() => {
                  hapticMap.impactLight();
                  setSnippets((list) => [...list, { start: "", end: "" }]);
                }}
              >
                <Plus className="mr-1 h-4 w-4" aria-hidden /> ещё отрезок
              </button>
            ) : null}
          </div>
        </section>
      ) : step === 6 ? (
        <section>
          <SectionTitle hint="Необязательно. Например, что важно на обложке или где в треке главный момент.">
            Комментарий
          </SectionTitle>
          <textarea
            className={cn(WIZARD_INPUT_CLASS, "min-h-[132px] resize-none")}
            value={comment}
            maxLength={PROMO_LIMITS.maxComment}
            onChange={(e) => setComment(e.target.value)}
          />
          <p className="mt-1.5 text-right text-[12.5px] text-omf-graphite">
            {comment.length} / {PROMO_LIMITS.maxComment}
          </p>
        </section>
      ) : (
        <section>
          <SectionTitle>Проверьте заказ</SectionTitle>
          <div className="flex gap-3">
            {order.cover_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={order.cover_url} alt="" className="h-24 w-24 shrink-0 rounded-control object-cover" />
            ) : null}
            <div className="min-w-0">
              <p className="truncate text-[17px] font-semibold">{artist}</p>
              <p className="truncate text-[15px] text-omf-graphite">{title}</p>
              <p className="mt-1 truncate text-[13px] text-omf-graphite">{order.track_filename}</p>
            </div>
          </div>
          <dl className="mt-5 divide-y divide-omf-line rounded-control border border-omf-line bg-omf-surface text-[14px]">
            {(
              [
                ["Стиль", style ? STYLE_INFO[style].title : ""],
                ["Настроение", mood ? MOOD_INFO[mood].title : ""],
                ["Подпись", tagText || "Без подписи"],
                ["Порядок", artistBelow ? "Название, ник под ним" : "Ник над названием"],
                [
                  "Отрезки",
                  parsedSnippets
                    .map((s) => `${formatMinSec(s.startSec ?? 0)}–${formatMinSec(s.endSec ?? 0)}`)
                    .join(", ")
                ],
                ...(comment.trim() ? [["Комментарий", comment] as const] : [])
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 px-4 py-3">
                <dt className="shrink-0 text-omf-graphite">{k}</dt>
                <dd className="min-w-0 break-words text-right text-omf-ink">{v}</dd>
              </div>
            ))}
          </dl>
          {settings && settings.price_rub > 0 ? (
            <div className="mt-4 flex items-baseline justify-between px-1">
              <span className="text-[14px] text-omf-graphite">
                {settings.price_mode === "per_video"
                  ? `${validSnippetCount} × ${formatRub(settings.price_rub)}`
                  : "За заказ"}
              </span>
              <span className="text-[22px] font-bold">
                {formatRub(promoOrderPrice(settings.price_rub, settings.price_mode, validSnippetCount))}
              </span>
            </div>
          ) : null}
          <p className="mt-3 px-1 text-[13px] text-omf-graphite">Оплата — лично в чате с менеджером, после оформления.</p>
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
            <button type="button" className="omf-btn-primary w-full" disabled={busy || uploadPct != null} onClick={() => void next()}>
              {busy ? "Сохраняем…" : "Дальше"}
            </button>
          ) : (
            <button type="button" className="omf-btn-primary w-full" disabled={busy} onClick={() => void submit()}>
              {busy ? "Оформляем…" : "Оформить"}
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
