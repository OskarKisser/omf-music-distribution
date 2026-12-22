"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import Image from "next/image";
import { ArrowUpRight, Check, ChevronDown, Copy, Download, Send } from "lucide-react";
import { ScreenBack } from "@/components/ui/ScreenBack";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { AccentButton } from "@/components/ui/AccentButton";
import { ErrorState } from "@/components/ui/ErrorState";
import { BlurFade } from "@/components/magicui/blur-fade";
import { AnimatedSubscribeButton } from "@/components/magicui/animated-subscribe-button";
import { ReleaseSleeve } from "@/components/ReleaseSleeve";
import { cn } from "@/lib/utils";
import { parseCollaboratorsFromDb } from "@/lib/collaborators";
import { debugInit } from "@/lib/debug";
import { openSmartLink, shareSmartLink } from "@/lib/open-smart-link";
import { PERFORMANCE_LANGUAGE_LABELS, parsePerformanceLanguage } from "@/lib/performance-language";
import { normalizeReleaseStatus } from "@/lib/release-status";
import { shouldShowSmartLinkCta } from "@/lib/smart-link-cta";
import { markStatusSeen } from "@/lib/seen-release-status";
import { isAdminUi } from "@/lib/admin";
import { USER_REQUEST_TIMEOUT_MESSAGE } from "@/lib/errors";
import { loadSupabaseBrowser } from "@/lib/supabase-lazy";
import { getTelegramUserId, initTelegramWebApp } from "@/lib/telegram";
import { getReleaseDisplayTitle } from "@/repositories/releases/types";
import {
  getCachedReleaseDetails,
  loadReleaseDetails,
  type ReleaseDetailsData
} from "@/lib/release-details-cache";
import { RejectionNotice } from "@/components/RejectionNotice";
import { describeRejection } from "@/lib/rejection-reasons";
import { reopenRejectedRelease, resumeDraftFromRelease } from "@/features/release/createRelease/actions/lazy";
import {
  DSP_REVIEW_DAYS_TEXT,
  getReleaseNextStep,
  MODERATION_SLA_HOURS,
  type NextStepKind,
  type ReleaseNextStep
} from "@/lib/release-next-step";
import { StatusRing } from "@/components/library/StatusRing";
import { CoverWithVinyl } from "@/components/ui/CoverWithVinyl";
import { ReleaseJourney } from "@/components/library/ReleaseJourney";
import { formatPlatforms, readPlatformIssue } from "@/lib/platform-issue";
import { ReleaseTakedownRequest } from "@/components/ReleaseTakedownRequest";
import { useCreateReleaseDraftStore } from "@/features/release/createRelease/store";
import { hapticMap } from "@/lib/haptic-map";
import { toast } from "sonner";

type ReleaseDetailsTrackRow = {
  title: string;
  explicit: boolean;
  duration: number | null;
  index: number;
};

type ReleaseDetailsRow = {
  id: string;
  user_id: number | string;
  artist_name: string;
  track_name: string;
  title?: string | null;
  artwork_url: string | null;
  audio_url: string | null;
  release_type: string;
  genre: string;
  sub_genre?: string | null;
  status: string;
  error_message: string | null;
  admin_notes?: string | null;
  rejection_reasons?: string[] | null;
  submitted_at?: string | null;
  created_at: string;
  smart_link: string | null;
  release_date?: string | null;
  explicit?: boolean | null;
  is_explicit?: boolean | null;
  performance_language?: string | null;
  isrc?: string | null;
  upc?: string | null;
  collaborators?: unknown;
  music_author?: string | null;
  takedown_requested_at?: string | null;
  platform_issue_platforms?: string[] | null;
  platform_issue_reasons?: string[] | null;
  platform_issue_at?: string | null;
  tracks: ReleaseDetailsTrackRow[];
};

function formatReleaseTypeLabel(type: string | null | undefined): string {
  const t = (type ?? "").toLowerCase();
  if (t === "single") return "Сингл";
  if (t === "ep") return "EP";
  if (t === "album") return "Альбом";
  const s = (type ?? "").trim();
  return s.length > 0 ? s.toUpperCase() : "—";
}

function formatReleaseDateRu(d: string | null | undefined): string | null {
  if (d == null) return null;
  const raw = String(d).trim();
  if (!raw) return null;
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? new Date(`${raw}T12:00:00`) : new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  return parsed
    .toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" })
    .replace(/\s*г\.?$/, "");
}

function formatTrackDurationSec(sec: number | null | undefined): string | null {
  if (sec == null || !Number.isFinite(Number(sec))) return null;
  const n = Math.floor(Number(sec));
  const s = n % 60;
  const m = Math.floor(n / 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function formatFeaturingProducers(collaboratorsRaw: unknown): string | null {
  const list = parseCollaboratorsFromDb(collaboratorsRaw);
  const parts: string[] = [];
  for (const c of list) {
    const name = c.name.trim();
    if (!name) continue;
    if (c.role === "featuring") parts.push(`${name} (фит)`);
    else if (c.role === "producer") parts.push(`${name} (продюсер)`);
  }
  return parts.length > 0 ? parts.join(", ") : null;
}

/** Заголовок рядом с кольцом: для проверки — сколько уже ждём («На проверке 5 ч»). */
function statusHeadline(status: ReleaseNextStep): { title: string } {
  if (status.kind === "waiting") return { title: status.cardLine };
  return { title: status.title };
}

/** Одна строка под заголовком статуса; подробности — в «Помощи». */
function statusLine(kind: NextStepKind, notifiesInTelegram: boolean): string {
  const where = notifiesInTelegram ? "сюда и в Telegram" : "сюда";
  switch (kind) {
    case "approved_link":
      return "Релиз на площадках. Отправь ссылку слушателям.";
    case "approved_no_link":
      return `Ушёл на площадки. Ссылку пришлём ${where} через ${DSP_REVIEW_DAYS_TEXT}.`;
    case "waiting":
      return `Обычно до ${MODERATION_SLA_HOURS} часов. Решение придёт ${where}.`;
    case "waiting_long":
      return `Обычно это до ${MODERATION_SLA_HOURS} часов. Напиши нам, посмотрим, что случилось.`;
    case "fix":
      return "Исправь замечание и отправь релиз снова.";
    case "finish_draft":
      return "Продолжи с того места, где остановился, и отправь на проверку.";
    case "submit":
      return "Файлы загружены, осталось отправить на проверку.";
    default:
      return "Обнови экран чуть позже.";
  }
}

async function copySmartLink(link: string): Promise<boolean> {
  hapticMap.impactLight();
  try {
    await navigator.clipboard.writeText(link);
    toast.success("Ссылка скопирована");
    return true;
  } catch {
    toast.error("Не получилось скопировать. Зажми ссылку под кнопкой и скопируй вручную.");
    return false;
  }
}

const RELEASE_DETAILS_TIMEOUT_MS = 12000;

function toDetailsRow(data: NonNullable<ReleaseDetailsData>): ReleaseDetailsRow {
  const tracks: ReleaseDetailsTrackRow[] = data.tracks.map((row) => ({
    title: typeof row.title === "string" ? row.title : "",
    explicit: Boolean(row.explicit),
    duration: row.duration ?? null,
    index: row.index ?? 0
  }));
  return {
    ...(data.record as unknown as Omit<ReleaseDetailsRow, "tracks">),
    tracks
  };
}

export default function ReleaseDetailsClient() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [userId, setUserId] = useState<number | null>(null);
  const [webUserId, setWebUserId] = useState<string | null>(null);
  const [identityResolved, setIdentityResolved] = useState(false);
  /** Уже открывали в этом сеансе — показываем сразу, свежие данные придут фоном. */
  const [release, setRelease] = useState<ReleaseDetailsRow | null>(() => {
    const cached = params.id ? getCachedReleaseDetails(params.id) : undefined;
    return cached ? toDetailsRow(cached) : null;
  });
  const [loading, setLoading] = useState(() => !(params.id && getCachedReleaseDetails(params.id)));
  const [error, setError] = useState<string | null>(null);
  const [fixing, setFixing] = useState(false);
  const [dataOpen, setDataOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    debugInit("release/details", "init start");
    initTelegramWebApp();
    const tid = getTelegramUserId();
    setUserId(tid);
    // Mini App: пользователь уже известен — веб-сессию не проверяем и клиент Supabase не грузим.
    if (tid != null) {
      setIdentityResolved(true);
      return;
    }
    void loadSupabaseBrowser()
      .then((sb) => sb.auth.getSession())
      .then(({ data: { session } }) => {
        setWebUserId(session?.user?.id ?? null);
      })
      .finally(() => {
        setIdentityResolved(true);
      });
    debugInit("release/details", "init done");
  }, []);

  useEffect(() => {
    if (!params.id) return;
    if (!identityResolved) return;
    const isAdminView = isAdminUi();
    const hasIdentity = isAdminView || userId != null || webUserId != null;
    if (!hasIdentity && process.env.NODE_ENV === "production") {
      setLoading(false);
      return;
    }

    let cancelled = false;
    let timeoutId: number | null = null;
    const load = async () => {
      const hasCached = getCachedReleaseDetails(params.id) != null;
      if (!hasCached) setLoading(true);
      setError(null);
      const startedAt = Date.now();
      debugInit("release/details", "load start", { releaseId: params.id, userId, webUserId });
      try {
        // Через API владельца: RLS по anon-ключу больше не отдаёт релизы по x-telegram-user-id.
        const queryPromise = loadReleaseDetails(params.id);
        queryPromise.catch(() => {});
        const timeoutPromise = new Promise<Awaited<typeof queryPromise>>((_, reject) => {
          timeoutId = window.setTimeout(() => {
            reject(new Error(USER_REQUEST_TIMEOUT_MESSAGE));
          }, RELEASE_DETAILS_TIMEOUT_MS);
        });

        const data = await Promise.race([queryPromise, timeoutPromise]);
        if (timeoutId != null) {
          window.clearTimeout(timeoutId);
          timeoutId = null;
        }

        if (!cancelled) {
          setRelease(data ? toDetailsRow(data) : null);
        }
        debugInit("release/details", "load success", {
          releaseId: params.id,
          hasData: Boolean(data),
          durationMs: Date.now() - startedAt
        });
      } catch (e: unknown) {
        if (timeoutId != null) {
          window.clearTimeout(timeoutId);
          timeoutId = null;
        }
        console.error("[release/details] load failed", e);
        // Фоновое обновление упало — оставляем показанную копию, ошибку показываем только без данных.
        if (!cancelled && !hasCached) {
          setError(e instanceof Error ? e.message : "Не удалось загрузить релиз.");
        }
      } finally {
        if (!cancelled) setLoading(false);
        debugInit("release/details", "load finished", {
          releaseId: params.id,
          durationMs: Date.now() - startedAt
        });
      }
    };

    void load();
    return () => {
      cancelled = true;
      if (timeoutId != null) {
        window.clearTimeout(timeoutId);
      }
    };
  }, [params.id, userId, webUserId, identityResolved]);

  const shell = (children: React.ReactNode) => (
    <div className="relative isolate mx-auto w-full max-w-lg px-1 pb-40 pt-4 text-omf-ink">{children}</div>
  );

  /** Открыли по ссылке из бота — истории нет, «Назад» ведёт в релизы. */
  const goBack = () => {
    if (typeof window !== "undefined" && window.history.length > 1) router.back();
    else router.push("/library");
  };
  const backButton = <ScreenBack label="Релизы" onBack={goBack} className="mb-4" />;

  const handleFixRejected = async (releaseId: string) => {
    hapticMap.impactLight();
    setFixing(true);
    try {
      const path = await reopenRejectedRelease(releaseId);
      if (!path) {
        toast.error(
          useCreateReleaseDraftStore.getState().submitError ?? "Не удалось открыть релиз для правок."
        );
        return;
      }
      router.push(path);
    } finally {
      setFixing(false);
    }
  };

  const handleResumeDraft = async (releaseId: string) => {
    hapticMap.impactLight();
    setFixing(true);
    try {
      const path = await resumeDraftFromRelease(releaseId);
      if (!path) {
        toast.error(useCreateReleaseDraftStore.getState().submitError ?? "Не удалось открыть черновик.");
        return;
      }
      router.push(path);
    } finally {
      setFixing(false);
    }
  };

  useEffect(() => {
    if (!release) return;
    const st = normalizeReleaseStatus(release.status);
    if (st === "ready" || st === "failed") markStatusSeen(release.id, st);
  }, [release]);

  if (!release && (!identityResolved || loading)) {
    return shell(
      <div aria-busy="true">
        {backButton}
        <div className="skeleton-shimmer-bg mx-auto aspect-square w-[58%] max-w-[232px] rounded-[22px]" />
        <div className="skeleton-shimmer-bg mx-auto mt-5 h-7 w-1/2 rounded" />
        <div className="skeleton-shimmer-bg mx-auto mt-2 h-4 w-1/3 rounded" />
        <div className="mt-6 grid grid-cols-[52px_1fr] items-center gap-3.5">
          <div className="skeleton-shimmer-bg h-[52px] w-[52px] rounded-full" />
          <div className="space-y-2">
            <div className="skeleton-shimmer-bg h-4 w-2/5 rounded" />
            <div className="skeleton-shimmer-bg h-3.5 w-4/5 rounded" />
          </div>
        </div>
        <div className="skeleton-shimmer-bg mt-4 h-[52px] rounded-[16px]" />
      </div>
    );
  }

  if (identityResolved && userId == null && webUserId == null && process.env.NODE_ENV === "production") {
    return shell(
      <>
        <h1 className="text-[24px] font-extrabold tracking-[-0.03em]">Нужен вход</h1>
        <p className="mt-2 text-[15px] text-omf-graphite">
          Открой приложение из Telegram или войди в веб-кабинет, чтобы увидеть релиз.
        </p>
      </>
    );
  }

  if (error) {
    return shell(
      <>
        {backButton}
        <ErrorState title="Не удалось открыть релиз" text={error} onRetry={() => window.location.reload()} />
      </>
    );
  }

  if (!release) {
    return shell(
      <>
        {backButton}
        <ErrorState
          title="Релиз не найден"
          text="Возможно, его удалили или ссылка открыта с другого аккаунта."
          onRetry={() => router.push("/library")}
          retryLabel="К релизам"
        />
      </>
    );
  }

  const displayTitle = getReleaseDisplayTitle(release) || "Без названия";
  const genreLine = [release.genre?.trim(), release.sub_genre?.trim()].filter(Boolean).join(", ");
  const releaseDateLabel = formatReleaseDateRu(release.release_date ?? null);
  const langLabel = PERFORMANCE_LANGUAGE_LABELS[parsePerformanceLanguage(release.performance_language)];
  const isExplicit = Boolean(release.explicit ?? release.is_explicit);
  const featuringLine = formatFeaturingProducers(release.collaborators);
  const sortedTracks = [...release.tracks].sort((a, b) => a.index - b.index);
  const smartLink =
    shouldShowSmartLinkCta(release.status, release.smart_link) && release.smart_link?.trim()
      ? release.smart_link.trim()
      : null;

  const typeLabel = formatReleaseTypeLabel(release.release_type);
  const passportRows: { label: string; value: string }[] = [{ label: "Формат", value: typeLabel }];
  if (genreLine.length > 0) passportRows.push({ label: "Жанр", value: genreLine });
  if (releaseDateLabel) passportRows.push({ label: "Дата выхода", value: releaseDateLabel });
  passportRows.push({ label: "Язык", value: langLabel });
  passportRows.push({ label: "Мат в тексте", value: isExplicit ? "Есть" : "Нет" });
  const musicAuthor = release.music_author?.trim();
  if (musicAuthor) passportRows.push({ label: "Автор бита", value: musicAuthor });
  if (featuringLine) passportRows.push({ label: "Участники", value: featuringLine });
  const isrc = release.isrc?.trim();
  if (isrc) passportRows.push({ label: "ISRC", value: isrc });
  const upc = release.upc?.trim();
  if (upc) passportRows.push({ label: "UPC", value: upc });
  /** Свёрнутая строка «Данные релиза»: формат и дата без года. */
  const dataSummary = [typeLabel, releaseDateLabel?.replace(/\s\d{4}$/, "")].filter(Boolean).join(", ");

  const notifiesInTelegram = userId != null;
  const platformIssue = readPlatformIssue(release);
  const status = getReleaseNextStep({
    status: release.status,
    smartLink,
    submittedAt: release.submitted_at,
    notifiesInTelegram,
    platformIssue
  });
  const headline = statusHeadline(status);

  const coverUrl = release.artwork_url;
  const coverBlurSrc = coverUrl || null;

  return shell(
    <>
      {/* Фон экрана — та же обложка, размытая на всю ширину. */}
      {coverBlurSrc ? (
        <div className="pointer-events-none absolute left-1/2 top-0 -z-10 h-[440px] w-screen -translate-x-1/2 overflow-hidden" aria-hidden>
          <Image
            src={coverBlurSrc}
            alt=""
            fill
            sizes="160px"
            unoptimized={coverBlurSrc.startsWith("blob:") || coverBlurSrc.startsWith("data:")}
            className="scale-125 object-cover opacity-45 blur-3xl saturate-150"
          />
          <div className="absolute inset-0 bg-[linear-gradient(180deg,transparent_25%,var(--omf-bg))]" />
        </div>
      ) : null}
      {backButton}

      <div className="mt-3">
        <CoverWithVinyl size={200}>
          <ReleaseSleeve
            seed={release.id}
            title={displayTitle}
            artist={release.artist_name}
            coverUrl={release.artwork_url}
            size="hero"
            priority
          />
        </CoverWithVinyl>
      </div>

      <h1 className="mt-6 break-words text-[36px] font-bold leading-none tracking-[-0.045em]">{displayTitle}</h1>
      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[15px] text-omf-graphite">
        <span>{release.artist_name}</span>
        {dataSummary ? (
          <>
            <span aria-hidden>·</span>
            <span>{dataSummary}</span>
          </>
        ) : null}
        <StatusBadge status={normalizeReleaseStatus(release.status)} />
      </div>

      <BlurFade delay={0.1}>
      <section aria-labelledby="release-status-title" className="glass-card mt-6 p-4">
        <div className="grid grid-cols-[52px_1fr] items-center gap-3.5">
          <StatusRing kind={status.kind} size={52} />
          <div className="min-w-0">
            <h2 id="release-status-title" className="text-[17px] font-semibold tracking-[-0.02em]">
              {headline.title}
            </h2>
            <p className="mt-0.5 text-[13.5px] leading-snug text-omf-graphite">
              {status.kind === "updating" ? status.body : statusLine(status.kind, notifiesInTelegram)}
            </p>
          </div>
        </div>

        <ReleaseJourney kind={status.kind} className="mt-5" />

        {status.kind === "updating" && platformIssue ? (
          <dl className="mt-4 divide-y divide-[var(--omf-line)] border-t border-[var(--omf-line)] text-[15px]">
            <div className="flex items-center justify-between gap-3 py-3">
              <dt className="min-w-0">{formatPlatforms(platformIssue.platforms)}</dt>
              <dd className="shrink-0 text-[14px] text-omf-yellow">обновляем</dd>
            </div>
            <div className="flex items-center justify-between gap-3 pt-3">
              <dt>Остальные площадки</dt>
              <dd className="shrink-0 text-[14px] text-omf-green">на месте</dd>
            </div>
          </dl>
        ) : null}

        {status.kind === "fix" ? (
          <RejectionNotice
            className="mt-4 rounded-[16px] border-0 bg-[color-mix(in_srgb,var(--omf-red)_10%,transparent)] p-3.5"
            showTitle={false}
            summary={describeRejection({
              adminNotes: release.admin_notes,
              errorMessage: release.error_message,
              rejectionReasons: release.rejection_reasons
            })}
            fixing={fixing}
            onFix={() => void handleFixRejected(release.id)}
          />
        ) : null}

        {smartLink ? (
          <>
            <div className="mt-4 flex h-[52px] items-center gap-2 rounded-[14px] bg-omf-surface-2 pl-4 pr-1">
              <span className="min-w-0 flex-1 truncate text-[16px] font-medium">
                {smartLink.replace(/^https?:\/\//, "").replace(/\/$/, "")}
              </span>
              {/* Magic UI AnimatedSubscribeButton: значок «копировать» сменяется галочкой. */}
              <AnimatedSubscribeButton
                subscribeStatus={copied}
                onClick={() => {
                  void copySmartLink(smartLink).then((ok) => {
                    if (!ok) return;
                    hapticMap.notificationSuccess();
                    setCopied(true);
                    window.setTimeout(() => setCopied(false), 1600);
                  });
                }}
                aria-label={copied ? "Ссылка скопирована" : "Скопировать ссылку"}
                className="omf-focus h-11 w-11 shrink-0 rounded-[10px] bg-transparent px-0 text-omf-graphite"
              >
                <span><Copy className="h-5 w-5" aria-hidden /></span>
                <span className="text-omf-green"><Check className="h-5 w-5" aria-hidden /></span>
              </AnimatedSubscribeButton>
            </div>
            <div className="mt-2.5 grid grid-cols-[1fr_auto] gap-2">
              <AccentButton
                type="button"
                onClick={() => {
                  hapticMap.impactLight();
                  shareSmartLink(smartLink, `${release.artist_name} — ${displayTitle}`);
                }}
              >
                <Send className="h-[18px] w-[18px]" aria-hidden />
                Поделиться
              </AccentButton>
              <button
                type="button"
                onClick={() => openSmartLink(smartLink)}
                className="omf-focus flex h-[52px] items-center gap-1.5 rounded-[16px] bg-omf-surface-2 px-4 text-[15px] font-semibold"
              >
                Открыть
                <ArrowUpRight className="h-4 w-4 text-omf-graphite" aria-hidden />
              </button>
            </div>
            {platformIssue ? (
              <p className="mt-1 text-center text-[13px] text-omf-faint">
                Ссылка работает. Когда площадки вернут релиз, он появится в ней сам.
              </p>
            ) : null}
          </>
        ) : null}

        {status.kind === "waiting_long" ? (
          <Link href="/requirements" className="omf-btn-secondary mt-4 w-full">
            Написать в поддержку
          </Link>
        ) : null}
        {status.kind === "finish_draft" || status.kind === "submit" ? (
          <AccentButton
            type="button"
            onClick={() => void handleResumeDraft(release.id)}
            disabled={fixing}
            className="mt-4"
          >
            {fixing ? "Открываем…" : "Продолжить"}
          </AccentButton>
        ) : null}
      </section>
      </BlurFade>

      <BlurFade delay={0.18}>
      <div className="glass-card mt-4 px-4 py-0">
        {sortedTracks.length > 1 ? (
          <ol aria-label={`Треки, ${sortedTracks.length}`}>
            {sortedTracks.map((t, i) => {
              const dur = formatTrackDurationSec(t.duration);
              return (
                <li
                  key={`${t.index}-${i}`}
                  className="flex items-baseline gap-3 border-b border-[var(--omf-line)] py-3 text-[15px]"
                >
                  <span className="w-4 shrink-0 tabular-nums text-omf-faint">{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate">{t.title.trim() || "Без названия"}</span>
                  {t.explicit ? (
                    <span
                      className="shrink-0 rounded-[4px] bg-omf-surface-2 px-1.5 py-0.5 text-[11px] font-bold text-omf-graphite"
                      title="Есть мат"
                    >
                      E
                    </span>
                  ) : null}
                  {dur ? <span className="shrink-0 tabular-nums text-omf-graphite">{dur}</span> : null}
                </li>
              );
            })}
          </ol>
        ) : null}

        <button
          type="button"
          onClick={() => setDataOpen((v) => !v)}
          aria-expanded={dataOpen}
          aria-controls="release-data"
          className={cn(
            "omf-focus flex w-full items-center justify-between gap-4 py-4 text-left text-[15px]",
            dataOpen && "border-b border-[var(--omf-line)]"
          )}
        >
          Данные релиза
          <span className="flex min-w-0 items-center gap-1.5 text-[13px] text-omf-graphite">
            <span className="truncate">{dataSummary}</span>
            <ChevronDown
              className={cn("h-4 w-4 shrink-0 text-omf-faint transition-transform", dataOpen && "rotate-180")}
              aria-hidden
            />
          </span>
        </button>
        <div id="release-data" className="omf-collapse" data-open={dataOpen} aria-hidden={!dataOpen}>
          <div>
            <dl>
              {passportRows.map((row) => (
                <div key={row.label} className="flex items-baseline justify-between gap-4 border-b border-[var(--omf-line)] py-3 last:border-b-0">
                  <dt className="shrink-0 text-[14px] text-omf-graphite">{row.label}</dt>
                  <dd className="min-w-0 break-words text-right text-[15px]">{row.value}</dd>
                </div>
              ))}
            </dl>
            {release.audio_url ? (
              <a
                href={release.audio_url}
                target="_blank"
                rel="noreferrer"
                className="omf-focus mb-3 mt-1 inline-flex items-center gap-1.5 rounded-full py-1 text-[14px] text-omf-ultra-text hover:text-omf-ink"
              >
                <Download className="h-4 w-4" aria-hidden />
                Скачать аудио
              </a>
            ) : null}
          </div>
        </div>
      </div>
      </BlurFade>

      <ReleaseTakedownRequest
        releaseId={release.id}
        status={release.status}
        takedownRequestedAt={release.takedown_requested_at}
        onRequested={(at) => setRelease((r) => (r ? { ...r, takedown_requested_at: at } : r))}
      />
    </>
  );
}
