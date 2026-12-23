"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, CircleHelp, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { PullRefreshBrand } from "@/components/PullRefreshBrand";
import { ReleaseRow } from "@/components/library/ReleaseRow";
import { ReferralInviteLink } from "@/components/ReferralCard";
import { ReferralWelcome, useReferralDiscountPending } from "@/components/ReferralWelcome";
import { FirstReleaseEmpty, type FirstReleaseFormat } from "@/components/library/FirstReleaseEmpty";
import { LibraryReleaseSkeletonGrid, Skeleton } from "@/components/ui/LibrarySkeleton";
import { motion } from "motion/react";
import { ErrorState } from "@/components/ui/ErrorState";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { reopenRejectedRelease, resumeDraftFromRelease } from "@/features/release/createRelease/actions/lazy";
import { prepareNewReleaseDraft, useCreateReleaseDraftStore } from "@/features/release/createRelease/store";
import { normalizeReleaseStatus } from "@/lib/release-status";
import { getReleaseDisplayTitle } from "@/repositories/releases.repo";
import { useReleases, type ReleaseListRow } from "@/lib/hooks/useReleases";
import { isUnseenDecision, markStatusSeen, readSeenStatuses } from "@/lib/seen-release-status";
import { hapticMap } from "@/lib/haptic-map";
import { prefetchReleaseDetails } from "@/lib/release-details-cache";
import { toast } from "sonner";
import { AuthGuard } from "@/components/AuthGuard";
import { useIsTelegramMiniApp } from "@/lib/hooks/useIsTelegramMiniApp";
import { pickProfileGreetingName, useAuthProfile } from "@/lib/hooks/useAuthProfile";
import { cn } from "@/lib/utils";
import { pickHeroArtistName } from "@/lib/artist-name";
import { RejectionNotice } from "@/components/RejectionNotice";
import { getReleaseNextStep, NEXT_STEP_TONE_CLASS, pluralRu } from "@/lib/release-next-step";
import { readPlatformIssue } from "@/lib/platform-issue";
import { releaseTypeLabel } from "@/lib/release-type-label";
import { ReleaseSleeve } from "@/components/ReleaseSleeve";
import { describeRejection, type RejectionSummary } from "@/lib/rejection-reasons";
import { getTelegramInitDataForApiHeader, getTelegramUserIdForSupabaseRequests, getTelegramUsername } from "@/lib/telegram";


type LibraryStatusFilter = "all" | "processing" | "ready" | "failed" | "draft";
type LibraryView = "all" | "drafts" | "moderation";

/** Фильтр по статусу нужен, когда релизов много; на коротком списке статус и так виден у каждой строки. */
const STATUS_FILTER_MIN_RELEASES = 5;

const STATUS_FILTER_CHIPS: { id: LibraryStatusFilter; label: string }[] = [
  { id: "all", label: "Все" },
  { id: "processing", label: "На проверке" },
  { id: "ready", label: "Приняты" },
  { id: "failed", label: "Вернули" },
  { id: "draft", label: "Черновики" }
];

/** Черновик и «не отправлен» — один фильтр: артисту в обоих случаях надо дописать и отправить. */
function matchesStatusFilter(status: string | null | undefined, filter: LibraryStatusFilter): boolean {
  if (filter === "all") return true;
  const s = normalizeReleaseStatus(status);
  if (filter === "draft") return s === "draft" || s === "pending";
  return s === filter;
}

/** Принят или уже снят с площадок — путь релиза пройден. */
function isOutStatus(status: string | null | undefined): boolean {
  const s = normalizeReleaseStatus(status);
  return s === "ready" || s === "removed";
}

function parseLibraryView(value: string | null): LibraryView {
  if (value === "drafts" || value === "moderation") return value;
  return "all";
}

function LibraryPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isTelegram = useIsTelegramMiniApp();
  const {
    userId,
    authReady,
    authMode,
    telegramUser: user,
    greetingName,
    releases,
    data,
    error,
    isLoading,
    isValidating,
    mutate
  } = useReleases();

  const { data: authProfile } = useAuthProfile(
    Boolean(authReady && authMode === "web"),
    authMode === "web" ? userId : null
  );

  const isWeb = !isTelegram;
  const referralDiscountPending = useReferralDiscountPending();

  const [resumingId, setResumingId] = useState<string | null>(null);
  /** Версия локального хранилища «просмотрено» — пересчитываем метки «Новое» после открытия релиза. */
  const [seenVersion, setSeenVersion] = useState(0);
  const [statusFilter, setStatusFilter] = useState<LibraryStatusFilter>("all");
  const didRetryInitialEmptyRef = useRef(false);
  const didRetryStuckInitialLoadRef = useRef(false);
  const didHardReloadRef = useRef(false);
  const [telegramInitialEmptyRetries, setTelegramInitialEmptyRetries] = useState(0);
  const [adminNotesModal, setAdminNotesModal] = useState<{
    id: string;
    title: string;
    summary: RejectionSummary;
  } | null>(null);
  const selectedView = parseLibraryView(searchParams.get("view"));

  /**
   * Маршрут карточки релиза динамический: без предзагрузки нажатие ждёт ответа сервера, прежде чем
   * показать каркас. Предзагружаем оболочку (loading) для первых карточек — дёшево, данных не тянет.
   */
  useEffect(() => {
    for (const r of releases.slice(0, 12)) router.prefetch(`/release/${r.id}`);
  }, [releases, router]);

  useEffect(() => {
    if (searchParams.get("fromCreate") !== "1") return;
    void mutate(undefined, { revalidate: true });
    router.replace("/library");
  }, [searchParams, mutate, router]);

  /** После отправки релиза / входа на экран — перезапрос списка (SWR + RLS user id из стора). */
  useEffect(() => {
    if (!authReady || userId == null) return;
    void mutate(undefined, { revalidate: true });
  }, [authReady, userId, mutate]);

  /**
   * На "холодном" заходе без кэша сессия/headers могут синхронизироваться
   * чуть позже первого запроса. Делаем один безопасный автоповтор.
   */
  useEffect(() => {
    if (!authReady || userId == null) return;
    if (isLoading || isValidating) return;
    if (error != null) return;
    if (releases.length > 0) {
      didRetryInitialEmptyRef.current = false;
      return;
    }
    if (didRetryInitialEmptyRef.current) return;
    didRetryInitialEmptyRef.current = true;
    void mutate(undefined, { revalidate: true });
  }, [authReady, userId, isLoading, isValidating, error, releases.length, mutate]);

  /**
   * Если первичная загрузка "залипла", делаем один автоматический повтор.
   * Это покрывает кейс, когда первый запрос стартует слишком рано и не завершает SWR-цикл.
   */
  useEffect(() => {
    if (!authReady || userId == null) return;
    const waitingForFirstData = (data === undefined && error == null) || (isLoading || isValidating);
    if (!waitingForFirstData) {
      didRetryStuckInitialLoadRef.current = false;
      return;
    }
    if (didRetryStuckInitialLoadRef.current) return;
    didRetryStuckInitialLoadRef.current = true;
    const t = window.setTimeout(() => {
      void mutate(undefined, { revalidate: true });
    }, 5000);
    return () => {
      window.clearTimeout(t);
    };
  }, [authReady, userId, data, error, isLoading, isValidating, mutate]);

  /**
   * На iOS Telegram иногда первый ответ приходит пустым, а следующий (как при ручном refresh) уже с релизами.
   * Перед показом empty-state делаем до 3 быстрых авто-повторов только в Telegram.
   */
  useEffect(() => {
    if (!isTelegram) return;
    if (!authReady || userId == null || authMode !== "telegram") return;
    if (isLoading || isValidating) return;
    if (error != null) return;
    if (releases.length > 0) {
      if (telegramInitialEmptyRetries !== 0) setTelegramInitialEmptyRetries(0);
      return;
    }
    if (telegramInitialEmptyRetries >= 3) return;

    const t = window.setTimeout(() => {
      setTelegramInitialEmptyRetries((n) => n + 1);
      void mutate(undefined, { revalidate: true });
    }, 400);

    return () => window.clearTimeout(t);
  }, [
    isTelegram,
    authReady,
    userId,
    authMode,
    isLoading,
    isValidating,
    error,
    releases.length,
    mutate,
    telegramInitialEmptyRetries
  ]);

  /**
   * Telegram WebView иногда "подвисает" на первом SWR-цикле, но обычный refresh сразу лечит экран.
   * Делаем ровно один auto-refresh на холодном старте, чтобы не заставлять пользователя обновлять вручную.
   */
  useEffect(() => {
    if (!isTelegram) return;
    if (!authReady || userId == null || authMode !== "telegram") return;
    if (didHardReloadRef.current) return;
    const waitingForFirstData = (data === undefined && error == null) || isLoading || isValidating;
    if (!waitingForFirstData) return;

    let timer: number | null = window.setTimeout(() => {
      if (didHardReloadRef.current) return;
      try {
        const key = "__library_first_load_hard_reload_done";
        if (sessionStorage.getItem(key) === "1") return;
        sessionStorage.setItem(key, "1");
      } catch {
        // ignore
      }
      didHardReloadRef.current = true;
      window.location.reload();
    }, 9000);

    return () => {
      if (timer != null) {
        window.clearTimeout(timer);
      }
    };
  }, [isTelegram, authReady, userId, authMode, data, error, isLoading, isValidating]);

  const viewFilteredReleases = useMemo(() => {
    if (selectedView === "drafts") {
      return releases.filter((r) => {
        const status = normalizeReleaseStatus(r.status);
        return status === "draft" || status === "pending";
      });
    }
    if (selectedView === "moderation") {
      return releases.filter((r) => normalizeReleaseStatus(r.status) === "processing");
    }
    return releases;
  }, [releases, selectedView]);

  const filteredReleases = useMemo(() => {
    if (selectedView !== "all") return viewFilteredReleases;
    if (statusFilter === "all") return viewFilteredReleases;
    return viewFilteredReleases.filter((r) => matchesStatusFilter(r.status, statusFilter));
  }, [viewFilteredReleases, selectedView, statusFilter]);

  const statusCounts = useMemo(() => {
    const out = {} as Record<LibraryStatusFilter, number>;
    for (const chip of STATUS_FILTER_CHIPS) {
      out[chip.id] = releases.filter((r) => matchesStatusFilter(r.status, chip.id)).length;
    }
    return out;
  }, [releases]);

  /** Вернули на доработку — первым делом наверху, а не где-то в списке. */
  const returnedReleases = useMemo(
    () => releases.filter((r) => normalizeReleaseStatus(r.status) === "failed"),
    [releases]
  );

  const handleCreate = useCallback(
    (format?: FirstReleaseFormat) => {
      hapticMap.impactLight();
      prepareNewReleaseDraft();
      router.push(format ? `/create/metadata?format=${format}` : "/create/metadata");
    },
    [router]
  );

  const handleResumeDraft = useCallback(
    async (release: ReleaseListRow) => {
      hapticMap.impactLight();
      setResumingId(release.id);
      try {
        const path = await resumeDraftFromRelease(release.id);
        if (!path) {
          const msg =
            useCreateReleaseDraftStore.getState().submitError ?? "Не удалось открыть черновик.";
          toast.error(msg);
          return;
        }
        router.push(path);
      } finally {
        setResumingId(null);
      }
    },
    [router]
  );

  const handleFixRejected = useCallback(
    async (releaseId: string) => {
      hapticMap.impactLight();
      setResumingId(releaseId);
      try {
        const path = await reopenRejectedRelease(releaseId);
        if (!path) {
          toast.error(
            useCreateReleaseDraftStore.getState().submitError ?? "Не удалось открыть релиз для правок."
          );
          return;
        }
        setAdminNotesModal(null);
        void mutate(undefined, { revalidate: true });
        router.push(path);
      } finally {
        setResumingId(null);
      }
    },
    [mutate, router]
  );

  const seenStatuses = useMemo(
    () => readSeenStatuses(releases.map((r) => r.id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [releases, seenVersion]
  );

  const hasReleases = releases.length > 0;
  const hasReleasesInView = viewFilteredReleases.length > 0;
  const telegramIdentityReady =
    !isTelegram ||
    authMode !== "telegram" ||
    userId != null ||
    getTelegramUserIdForSupabaseRequests() != null ||
    getTelegramInitDataForApiHeader().length > 0;
  /** Нет контекста пользователя (сессия / Telegram) или ещё не инициализировали */
  const showAuthWait = !authReady || userId === null || authMode === null || !telegramIdentityReady;
  const telegramInitialSyncHold =
    isTelegram &&
    authReady &&
    userId != null &&
    authMode === "telegram" &&
    error == null &&
    releases.length === 0 &&
    telegramInitialEmptyRetries < 3;
  const showListSkeleton =
    !hasReleases &&
    (((!showAuthWait && data === undefined && error == null && (isLoading || isValidating)) ||
      telegramInitialSyncHold));
  const showEmptyState =
    authReady &&
    userId != null &&
    !showListSkeleton &&
    !isLoading &&
    error == null &&
    releases.length === 0 &&
    telegramIdentityReady &&
    (!isTelegram || telegramInitialEmptyRetries >= 3);

  const artistFirstName = pickProfileGreetingName(authProfile ?? undefined, greetingName);

  const isEmpty = !showAuthWait && !showListSkeleton && !error && releases.length === 0;

  const heroArtistName = useMemo(() => pickHeroArtistName(releases, artistFirstName), [releases, artistFirstName]);

  /** Открыть релиз: черновик — в мастер, отклонённый — причина и «Исправить», остальное — экран релиза. */
  const openRelease = (release: ReleaseListRow) => {
    const normalized = normalizeReleaseStatus(release.status);
    const isDraft = normalized === "draft" || normalized === "pending";
    if (isDraft && resumingId === release.id) return;
    if (isUnseenDecision(normalized, seenStatuses[release.id])) {
      markStatusSeen(release.id, normalized);
      setSeenVersion((v) => v + 1);
    }
    if (isDraft) {
      void handleResumeDraft(release);
      return;
    }
    if (normalized === "failed") {
      hapticMap.notificationError();
      setAdminNotesModal({
        id: release.id,
        title: getReleaseDisplayTitle(release),
        summary: describeRejection({
          adminNotes: release.admin_notes,
          errorMessage: release.error_message,
          rejectionReasons: release.rejection_reasons
        })
      });
      return;
    }
    hapticMap.impactLight();
    // Данные карточки грузим параллельно с переходом, а не после него.
    prefetchReleaseDetails(release.id);
    router.push(`/release/${release.id}`);
  };

  const renderReleaseRow = (release: ReleaseListRow, listIndex: number) => {
    const normalized = normalizeReleaseStatus(release.status);
    const isDraft = normalized === "draft" || normalized === "pending";
    const nextStep = getReleaseNextStep({
      status: release.status,
      smartLink: release.smart_link,
      submittedAt: release.submitted_at,
      platformIssue: readPlatformIssue(release)
    });

    return (
      <ReleaseRow
        key={release.id}
        id={release.id}
        title={getReleaseDisplayTitle(release) || "Без названия"}
        artist={release.artist_name}
        coverUrl={release.artwork_url}
        kind={nextStep.kind}
        status={normalized}
        statusLine={{
          text: [releaseTypeLabel(release.release_type), nextStep.cardLine || nextStep.title]
            .filter(Boolean)
            .join(" · "),
          className: NEXT_STEP_TONE_CLASS[nextStep.tone]
        }}
        releaseDate={release.release_date}
        linkReady={Boolean(release.smart_link)}
        priority={listIndex < 6}
        busy={isDraft && resumingId === release.id}
        isNew={isUnseenDecision(normalized, seenStatuses[release.id])}
        onClick={() => openRelease(release)}
      />
    );
  };

  const heroTitle =
    selectedView === "drafts" ? "Черновики" : selectedView === "moderation" ? "На модерации" : "Релизы";
  const firstReturned = returnedReleases[0] ?? null;
  /** Релиз у модератора — отдельной карточкой с этапами над списком. */
  const reviewRelease =
    selectedView === "all" ? (releases.find((r) => normalizeReleaseStatus(r.status) === "processing") ?? null) : null;
  const reviewStep = reviewRelease
    ? getReleaseNextStep({
        status: reviewRelease.status,
        smartLink: reviewRelease.smart_link,
        submittedAt: reviewRelease.submitted_at,
        platformIssue: readPlatformIssue(reviewRelease)
      })
    : null;
  /** «Все»: сначала то, что готовится, потом вышедшие и принятые. Карточки сверху в списке не дублируем. */
  const pinnedIds = new Set<string>(
    [reviewRelease?.id, returnedReleases.length === 1 ? firstReturned?.id : undefined].filter((x): x is string => Boolean(x))
  );
  const listRows = selectedView === "all" && statusFilter === "all" ? filteredReleases.filter((r) => !pinnedIds.has(r.id)) : filteredReleases;
  const listGroups =
    selectedView === "all" && statusFilter === "all"
      ? [
          { title: "Готовятся", rows: listRows.filter((r) => !isOutStatus(r.status)) },
          { title: "Вышли и выходят", rows: listRows.filter((r) => isOutStatus(r.status)) }
        ]
      : [{ title: "", rows: listRows }];
  const firstReturnedReason = firstReturned
    ? describeRejection({
        adminNotes: firstReturned.admin_notes,
        errorMessage: firstReturned.error_message,
        rejectionReasons: firstReturned.rejection_reasons
      }).message.split("\n")[0]
    : "";

  return (
    <div className="min-h-app text-omf-ink">
      <PullRefreshBrand
        onRefresh={() => {
          hapticMap.impactLight();
          void mutate(undefined, { revalidate: true });
        }}
      />
      {isTelegram ? <ReferralWelcome onCreate={handleCreate} /> : null}

      <div className={cn("mx-auto w-full px-1 pb-40 pt-6", isWeb ? "max-w-[1100px]" : "max-w-lg")}>
        {showEmptyState && isEmpty ? null : (
        <header className="mb-6">
          <div className="flex items-center justify-between gap-3">
            <Link
              href="/settings"
              onClick={() => hapticMap.impactLight()}
              aria-label={`Профиль: ${heroArtistName}`}
              className="omf-focus group flex min-w-0 items-center gap-2.5 rounded-full pr-2"
            >
              <span
                aria-hidden
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[15px] font-semibold text-omf-on-accent shadow-[var(--omf-accent-glow)]"
                style={{ background: "var(--omf-accent-gradient)" }}
              >
                {(heroArtistName.trim()[0] ?? "?").toUpperCase()}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[15px] font-semibold text-omf-ink">{heroArtistName}</span>
                {hasReleases ? (
                  <span className="block text-[13px] text-omf-graphite">
                    {releases.length} {pluralRu(releases.length, ["релиз", "релиза", "релизов"])}
                  </span>
                ) : null}
              </span>
            </Link>
            <div className="flex shrink-0 items-center gap-2">
            <Link
              href="/requirements"
              onClick={() => hapticMap.impactLight()}
              aria-label="Помощь"
              className="omf-focus flex h-11 w-11 items-center justify-center rounded-full bg-omf-surface-2 text-omf-graphite transition-colors hover:text-omf-ink"
            >
              <CircleHelp className="h-5 w-5" strokeWidth={2} aria-hidden />
            </Link>
            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={() => handleCreate()}
              aria-label="Новый релиз"
              className="omf-focus flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-omf-on-accent shadow-[var(--omf-accent-glow)]"
              style={{ background: "var(--omf-accent-gradient)" }}
            >
              <Plus className="h-5 w-5" strokeWidth={2.4} aria-hidden />
            </motion.button>
            </div>
          </div>
          <h1 className="mt-6 text-[40px] font-bold leading-none tracking-[-0.05em] text-omf-ink">{heroTitle}</h1>
          {firstReturned && selectedView === "all" ? (
            <button
              type="button"
              onClick={() => openRelease(firstReturned)}
              className="omf-focus mt-4 flex w-full items-center gap-3 rounded-[20px] bg-[color-mix(in_srgb,var(--omf-red)_13%,transparent)] px-3.5 py-3 text-left shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--omf-red)_22%,transparent)] transition-transform active:scale-[0.98]"
            >
              <span className="block w-10 shrink-0">
                <ReleaseSleeve
                  seed={firstReturned.id}
                  title={getReleaseDisplayTitle(firstReturned) || "Без названия"}
                  coverUrl={firstReturned.artwork_url}
                  size="thumb"
                />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-semibold text-omf-ink">
                  {returnedReleases.length > 1
                    ? `${returnedReleases.length} ${pluralRu(returnedReleases.length, ["релиз", "релиза", "релизов"])} вернули`
                    : `«${getReleaseDisplayTitle(firstReturned) || "Без названия"}» вернули`}
                </span>
                <span className="block truncate text-[13px] text-[var(--omf-red-text)]">
                  {firstReturnedReason || "Посмотри замечания модератора"}
                </span>
              </span>
              {/* Magic UI PulsatingButton (пульс без вложенной кнопки: вся строка уже кнопка). */}
              <span
                className="flex shrink-0 animate-magic-pulse items-center gap-0.5 rounded-full bg-[var(--omf-red)] py-1.5 pl-3 pr-2 text-[13px] font-semibold text-white"
                style={{ ["--pulse-color" as string]: "rgba(239,82,87,0.35)", ["--duration" as string]: "2.2s", ["--distance" as string]: "6px" }}
              >
                Исправить
                <ChevronRight className="h-4 w-4" aria-hidden />
              </span>
            </button>
          ) : null}
          {reviewRelease ? (
            <button
              type="button"
              onClick={() => openRelease(reviewRelease)}
              className="omf-focus omf-card mt-4 w-full p-4 text-left transition-transform active:scale-[0.98]"
            >
              <span className="flex items-center gap-3">
                <span className="block w-[52px] shrink-0">
                  <ReleaseSleeve
                    seed={reviewRelease.id}
                    title={getReleaseDisplayTitle(reviewRelease) || "Без названия"}
                    coverUrl={reviewRelease.artwork_url}
                    size="thumb"
                  />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[17px] font-semibold text-omf-ink">
                    {getReleaseDisplayTitle(reviewRelease) || "Без названия"}
                  </span>
                  <span className={cn("block truncate text-[14px]", NEXT_STEP_TONE_CLASS[reviewStep!.tone])}>
                    {reviewStep!.cardLine || reviewStep!.title}
                  </span>
                </span>
              </span>
              <span className="mt-4 grid grid-cols-3 gap-1.5" aria-label="Этап: проверка">
                {["Отправлен", "Проверка", "На площадках"].map((label, i) => (
                  <span key={label} className="min-w-0">
                    <span className="relative block h-1.5 overflow-hidden rounded-full bg-omf-surface-2">
                      {i === 0 ? <span className="absolute inset-0 bg-omf-ultra" /> : null}
                      {i === 1 ? (
                        <motion.span
                          className="absolute inset-0 origin-left bg-omf-ultra"
                          initial={{ scaleX: 0 }}
                          animate={{ scaleX: 0.45 }}
                          transition={{ duration: 0.8, delay: 0.3, ease: "easeOut" }}
                        />
                      ) : null}
                    </span>
                    <span className={cn("mt-1.5 block truncate text-[12px]", i <= 1 ? "text-omf-ink" : "text-omf-faint")}>{label}</span>
                  </span>
                ))}
              </span>
            </button>
          ) : null}
        </header>
        )}

        {!hasReleases && showListSkeleton && !showAuthWait ? (
          <div aria-busy="true" aria-label="Загружаем релизы">
            <LibraryReleaseSkeletonGrid count={5} variant="rows" />
          </div>
        ) : !hasReleases && showAuthWait ? (
          <div aria-busy="true" role="status">
            <span className="sr-only">
              {!authReady
                ? "Загрузка…"
                : userId === null || authMode === null
                  ? "Подключаем Telegram…"
                  : "Загружаем релизы…"}
            </span>
            <LibraryReleaseSkeletonGrid count={5} variant="rows" />
          </div>
        ) : !showListSkeleton && error != null ? (
          <ErrorState
            title="Не удалось загрузить релизы"
            text="Проверь интернет и попробуй ещё раз. Если не поможет, перезапусти приложение."
            retryLabel="Загрузить снова"
            onRetry={() => void mutate(undefined, { revalidate: true })}
          />
        ) : showEmptyState && isEmpty ? (
          <FirstReleaseEmpty
            artistName={heroArtistName}
            username={isTelegram ? getTelegramUsername() : null}
            onCreate={handleCreate}
            referralDiscountPending={referralDiscountPending}
            showInvite={isTelegram}
          />
        ) : (
          <>
            {releases.length >= STATUS_FILTER_MIN_RELEASES && error == null && selectedView === "all" && (
              <div
                className="omf-fade-right -mr-1 mb-2 flex gap-1.5 overflow-x-auto pr-8 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                role="tablist"
                aria-label="Фильтр по статусу"
              >
                {STATUS_FILTER_CHIPS.map((chip) => {
                  const active = statusFilter === chip.id;
                  const count = statusCounts[chip.id] ?? 0;
                  if (chip.id !== "all" && count === 0) return null;
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => {
                        hapticMap.impactLight();
                        setStatusFilter(chip.id);
                      }}
                      className={cn(
                        "omf-focus relative shrink-0 rounded-full px-4 py-2 text-[14px] font-medium transition-colors",
                        active ? "text-omf-bg" : "text-omf-graphite hover:text-omf-ink"
                      )}
                    >
                      {active ? (
                        <motion.span
                          layoutId="library-status-filter"
                          className="absolute inset-0 rounded-full bg-omf-ink"
                          transition={{ type: "spring", stiffness: 500, damping: 40 }}
                        />
                      ) : (
                        <span className="absolute inset-0 rounded-full border border-[var(--omf-line-strong)]" />
                      )}
                      <span className="relative">
                        {chip.label}
                        <span className="ml-1 tabular-nums opacity-60">{count}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {hasReleasesInView && filteredReleases.length === 0 && (
              <p className="mb-6 text-[14px] text-omf-graphite">С таким статусом релизов нет.</p>
            )}

            {!hasReleasesInView && hasReleases && selectedView !== "all" && (
              <p className="mb-6 text-[14px] text-omf-graphite">Здесь пока пусто.</p>
            )}

            {listGroups.map((group, gi) =>
              group.rows.length ? (
                <section key={group.title || `rows-${gi}`} className="mt-4">
                  {group.title ? <h2 className="mb-1 text-[13px] font-medium text-omf-faint">{group.title}</h2> : null}
                  <div
                    key={statusFilter}
                    className={cn("flex flex-col divide-y divide-[var(--omf-line)]", isWeb && "sm:grid sm:grid-cols-2 sm:gap-x-6 sm:divide-y-0")}
                  >
                    {group.rows.map((release) => renderReleaseRow(release, filteredReleases.indexOf(release)))}
                  </div>
                </section>
              ) : null
            )}

            {isTelegram && selectedView === "all" ? (
              <div className="mt-5 flex justify-center">
                <ReferralInviteLink />
              </div>
            ) : null}
          </>
        )}
      </div>

      <BottomSheet
        open={adminNotesModal != null}
        onClose={() => setAdminNotesModal(null)}
        header={(titleId) =>
          adminNotesModal ? (
            <div className="min-w-0">
              <p className="truncate text-[13px] text-omf-graphite">{adminNotesModal.title}</p>
              <h2 id={titleId} className="mt-0.5 text-[18px] font-bold tracking-tight text-omf-ink">
                Почему релиз отклонён
              </h2>
            </div>
          ) : null
        }
      >
        {adminNotesModal ? (
          <>
            <RejectionNotice
              className="border-0 p-0"
              showTitle={false}
              summary={adminNotesModal.summary}
              fixing={resumingId === adminNotesModal.id}
              onFix={() => void handleFixRejected(adminNotesModal.id)}
            />
            <button type="button" className="omf-btn-secondary mt-3 w-full" onClick={() => setAdminNotesModal(null)}>
              Закрыть
            </button>
          </>
        ) : null}
      </BottomSheet>
    </div>
  );
}

export default function LibraryPage() {
  return (
    <AuthGuard>
      <Suspense
        fallback={
          <div className="min-h-app px-5 pb-40 pt-10">
            <div className="mx-auto max-w-lg">
              <Skeleton className="mb-8 h-[84px] w-3/4 rounded-[20px]" />
              <LibraryReleaseSkeletonGrid count={4} variant="rows" />
            </div>
          </div>
        }
      >
        <LibraryPageInner />
      </Suspense>
    </AuthGuard>
  );
}
