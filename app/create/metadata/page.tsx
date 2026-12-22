"use client";

import { useEffect, useRef, useMemo, useState, useCallback } from "react";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { useForm, type FieldErrors } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { borderForField } from "@/features/release/createRelease/components/metadata/field-borders";
import { DraftOfferBanner } from "@/features/release/createRelease/components/metadata/DraftOfferBanner";
import { GenreField } from "@/features/release/createRelease/components/metadata/GenreField";
import { MetadataSkeleton } from "@/features/release/createRelease/components/metadata/MetadataSkeleton";
import { MetadataTextField } from "@/features/release/createRelease/components/metadata/MetadataTextField";
import { ReleaseDateField } from "@/features/release/createRelease/components/metadata/ReleaseDateField";
import { ReleaseTypeField } from "@/features/release/createRelease/components/metadata/ReleaseTypeField";
import { MetadataSelectField } from "@/features/release/createRelease/components/MetadataSelectField";
import { CreateShell } from "@/features/release/createRelease/components/CreateShell";
import { WizardActionBar } from "@/features/release/createRelease/components/WizardActionBar";
import { WizardToggleRow } from "@/features/release/createRelease/components/WizardToggleRow";
import { pluralRu } from "@/lib/release-next-step";
import {
  FIXED_RELEASE_LABEL,
  metadataSchema
} from "@/features/release/createRelease/schemas";
import type { CreateMetadata } from "@/features/release/createRelease/types";
import { useCreateReleaseDraftStore } from "@/features/release/createRelease/store";
import {
  fetchLatestDraftReleaseIdForUser,
  hydrateFromReleaseId,
  initUserContextInStore,
  saveDraftAction,
  startReleaseFromPrevious,
  syncPassportFormToReleaseDraft
} from "@/features/release/createRelease/actions";
import { logClientError } from "@/lib/logger";
import { firstRhfErrorMessage } from "@/lib/rhf-first-error";
import { hapticMap } from "@/lib/haptic-map";
import { toast } from "sonner";
import { getTelegramUserId } from "@/lib/telegram";
import {
  getMetadataFieldWarningFlags,
  validateMetadata,
  type ReleaseMetadata
} from "@/lib/metadata-validator";
import {
  PERFORMANCE_LANGUAGE_LABELS,
  PERFORMANCE_LANGUAGE_OPTIONS
} from "@/lib/performance-language";
import { BusyLabel } from "@/components/BusyLabel";
import { LICENSE_TYPE_LABELS, LICENSE_TYPE_VALUES } from "@/lib/release-rights";

const ArtistProfileLinksSection = dynamic(
  () =>
    import("@/features/release/createRelease/components/ArtistProfileLinksSection").then(
      (m) => m.ArtistProfileLinksSection
    ),
  { ssr: false }
);

function CreateMetadataPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const releaseIdParam = searchParams.get("releaseId");

  const storeMetadata = useCreateReleaseDraftStore((s) => s.metadata);
  const releaseId = useCreateReleaseDraftStore((s) => s.releaseId);
  const hasHydrated = useCreateReleaseDraftStore((s) => s.hasHydrated);
  const setMetadata = useCreateReleaseDraftStore((s) => s.setMetadata);
  const storeTracks = useCreateReleaseDraftStore((s) => s.tracks);
  const setTracks = useCreateReleaseDraftStore((s) => s.setTracks);
  const syncTrackFilesLength = useCreateReleaseDraftStore((s) => s.syncTrackFilesLength);
  const [isHydrating, setIsHydrating] = useState(Boolean(releaseIdParam));
  const [hydrateError, setHydrateError] = useState<string | null>(null);
  const [draftOfferId, setDraftOfferId] = useState<string | null>(null);

  useEffect(() => {
    initUserContextInStore();
  }, []);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (!releaseIdParam) return;
      setHydrateError(null);
      setIsHydrating(true);
      try {
        await hydrateFromReleaseId(releaseIdParam);
      } catch (error) {
        console.error("[create/metadata] hydrateFromReleaseId failed", error);
        logClientError({
          error,
          screenName: "CreateMetadata_hydrate",
          route: "/create/metadata"
        });
        if (!cancelled) {
          setHydrateError("Не удалось загрузить данные релиза. Попробуйте обновить страницу.");
        }
      } finally {
        if (!cancelled) setIsHydrating(false);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [releaseIdParam]);

  useEffect(() => {
    if (releaseIdParam) return;
    if (typeof window === "undefined") return;
    try {
      if (sessionStorage.getItem("omf_skip_draft_prompt") === "1") return;
    } catch {
      /* ignore */
    }
    initUserContextInStore();
    const uid = getTelegramUserId();
    if (!uid) return;
    const localRid = useCreateReleaseDraftStore.getState().releaseId;
    if (localRid) return;
    let cancelled = false;
    void (async () => {
      const id = await fetchLatestDraftReleaseIdForUser();
      if (!cancelled && id) setDraftOfferId(id);
    })();
    return () => {
      cancelled = true;
    };
  }, [releaseIdParam]);

  const defaultValues: CreateMetadata = useMemo(
    () => ({ ...storeMetadata, label: FIXED_RELEASE_LABEL }),
    [storeMetadata]
  );

  const {
    register,
    control,
    handleSubmit,
    watch,
    setValue,
    reset,
    getValues,
    formState: { errors, isDirty, dirtyFields, touchedFields, isSubmitting }
  } = useForm<CreateMetadata>({
    resolver: zodResolver(metadataSchema),
    mode: "onChange",
    defaultValues
  });

  const values = watch();
  const lastSyncedValuesRef = useRef<string>("");
  const serverSyncTimerRef = useRef<number | null>(null);

  const flushPassportToZustand = useCallback(() => {
    const v = getValues();
    const serialized = JSON.stringify(v);
    if (serialized === lastSyncedValuesRef.current) return;
    setMetadata(v);
    lastSyncedValuesRef.current = serialized;
  }, [getValues, setMetadata]);

  const clearServerSyncTimer = useCallback(() => {
    if (serverSyncTimerRef.current != null) {
      window.clearTimeout(serverSyncTimerRef.current);
      serverSyncTimerRef.current = null;
    }
  }, []);

  const flushPassportToServerNow = useCallback(() => {
    clearServerSyncTimer();
    const rid = useCreateReleaseDraftStore.getState().releaseId;
    if (!rid) return;
    void syncPassportFormToReleaseDraft(getValues());
  }, [clearServerSyncTimer, getValues]);

  // После rehydrate persist синхронизируем RHF один раз из store (без releaseId в URL).
  const didSyncHydratedDefaultsRef = useRef(false);
  useEffect(() => {
    if (releaseIdParam) return;
    if (!hasHydrated) return;
    if (didSyncHydratedDefaultsRef.current) return;
    didSyncHydratedDefaultsRef.current = true;
    const hydrated = { ...storeMetadata, label: FIXED_RELEASE_LABEL };
    reset(hydrated, { keepDirty: false });
    lastSyncedValuesRef.current = JSON.stringify(hydrated);
  }, [reset, releaseIdParam, hasHydrated, storeMetadata]);

  // Формат выбран на первом экране (?format=single|multi|ep|album). Применяем после сверки
  // пользователя и синхронизации с черновиком, чтобы их сброс не затёр выбор. Мультисингл — EP из двух треков.
  const formatParam = searchParams.get("format");
  const didApplyFormatRef = useRef(false);
  useEffect(() => {
    if (releaseIdParam || !hasHydrated || didApplyFormatRef.current) return;
    if (formatParam !== "single" && formatParam !== "multi" && formatParam !== "ep" && formatParam !== "album") return;
    didApplyFormatRef.current = true;
    const releaseType = formatParam === "multi" ? "ep" : formatParam;
    setValue("releaseType", releaseType, { shouldDirty: true, shouldValidate: true });
    setMetadata({ releaseType });
    const current = useCreateReleaseDraftStore.getState().tracks;
    if (releaseType !== "single" && current.length < 2) {
      const empty = { title: "", explicit: false, lyrics: "", featuringArtistNames: [] as string[] };
      setTracks([...current, empty, empty].slice(0, 2).map((t) => ({ ...empty, ...t })));
    }
    router.replace("/create/metadata");
  }, [formatParam, releaseIdParam, hasHydrated, setValue, setMetadata, setTracks, router]);

  // Кнопка бота «Начать новый релиз» (?from=<id прошлого>): имя, ФИО, жанр и профили уже заполнены.
  const fromParam = searchParams.get("from");
  const didPrefillRef = useRef(false);
  useEffect(() => {
    if (releaseIdParam || !fromParam || !hasHydrated || didPrefillRef.current) return;
    didPrefillRef.current = true;
    void (async () => {
      try {
        const metadata = { ...(await startReleaseFromPrevious(fromParam)), label: FIXED_RELEASE_LABEL };
        reset(metadata, { keepDirty: false });
        lastSyncedValuesRef.current = JSON.stringify(metadata);
      } catch (error) {
        // Не страшно: артист просто заполнит паспорт сам.
        console.warn("[create/metadata] prefill failed", error);
        toast.error("Не получилось подставить данные прошлого релиза. Заполни их сам.");
      }
      router.replace("/create/metadata");
    })();
  }, [fromParam, releaseIdParam, hasHydrated, reset, router]);

  // Single: keep store track list aligned with one WAV slot (avoid orphan trackFiles after EP → Single).
  useEffect(() => {
    if (values.releaseType !== "single") return;
    const tracks = useCreateReleaseDraftStore.getState().tracks;
    if (tracks.length <= 1) return;
    const releaseTitleTrim = values.releaseTitle?.trim() ?? "";
    const base = tracks[0] ?? { title: "", explicit: false };
    const trackTitleTrim = typeof base.title === "string" ? base.title.trim() : "";
    // Сохраняем уже введённое название трека (фит / полное имя), иначе — название релиза.
    setTracks([{ ...base, title: trackTitleTrim || releaseTitleTrim }]);
    syncTrackFilesLength(1);
  }, [values.releaseType, values.releaseTitle, setTracks, syncTrackFilesLength]);

  useEffect(() => {
    if (!releaseIdParam || isHydrating || hydrateError) return;
    const meta = useCreateReleaseDraftStore.getState().metadata;
    const normalized = { ...meta, label: FIXED_RELEASE_LABEL };
    reset(normalized, { keepDirty: false });
    lastSyncedValuesRef.current = JSON.stringify(normalized);
  }, [releaseIdParam, isHydrating, hydrateError, reset]);

  const metaForGuidelines = useMemo<ReleaseMetadata>(() => {
    const rawTitles = storeTracks.map((t) => t.title);
    const hasAnyTrackTitle = rawTitles.some((t) => t.trim().length > 0);
    return {
      primaryArtist: values.primaryArtist ?? "",
      releaseTitle: values.releaseTitle ?? "",
      trackTitles: hasAnyTrackTitle ? rawTitles : undefined
    };
  }, [values.primaryArtist, values.releaseTitle, storeTracks]);

  const guidelineFieldFlags = useMemo(
    () => getMetadataFieldWarningFlags(metaForGuidelines),
    [metaForGuidelines]
  );

  // Каждый символ → сразу в Zustand + localStorage (persist). Debounce убираем: при свайпе закрытия
  // Mini App таймер отменяется и прогресс не успевал сохраниться.
  useEffect(() => {
    if (!isDirty) return;
    const serialized = JSON.stringify(values);
    if (serialized === lastSyncedValuesRef.current) return;
    setMetadata(values);
    lastSyncedValuesRef.current = serialized;
  }, [values, isDirty, setMetadata]);

  // Уже есть строка в БД — дублируем паспорт в Supabase (редко: debounce), плюс мгновенно на blur / pagehide.
  useEffect(() => {
    if (!releaseId || !isDirty) return;
    clearServerSyncTimer();
    serverSyncTimerRef.current = window.setTimeout(() => {
      serverSyncTimerRef.current = null;
      void syncPassportFormToReleaseDraft(getValues());
    }, 1100);
    return () => clearServerSyncTimer();
  }, [values, isDirty, releaseId, getValues, clearServerSyncTimer]);

  // Ссылки на профили живут в сторе, а не в RHF: синхронизируем их отдельно.
  const releaseArtistLinks = useCreateReleaseDraftStore((s) => s.releaseArtistLinks);
  const lastSyncedLinksRef = useRef<string | null>(null);
  useEffect(() => {
    const serialized = JSON.stringify(releaseArtistLinks);
    if (lastSyncedLinksRef.current === null) {
      lastSyncedLinksRef.current = serialized;
      return;
    }
    if (serialized === lastSyncedLinksRef.current || !releaseId) return;
    lastSyncedLinksRef.current = serialized;
    clearServerSyncTimer();
    serverSyncTimerRef.current = window.setTimeout(() => {
      serverSyncTimerRef.current = null;
      void syncPassportFormToReleaseDraft(getValues());
    }, 1100);
    return () => clearServerSyncTimer();
  }, [releaseArtistLinks, releaseId, getValues, clearServerSyncTimer]);

  useEffect(() => {
    const onVisibilityHidden = () => {
      if (document.visibilityState !== "hidden") return;
      flushPassportToZustand();
    };
    const onPageHide = () => {
      flushPassportToZustand();
      void syncPassportFormToReleaseDraft(getValues(), { keepalive: true });
    };
    document.addEventListener("visibilitychange", onVisibilityHidden);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityHidden);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [flushPassportToZustand, getValues]);

  const onSubmit = useCallback(async (data: CreateMetadata) => {
    try {
      hapticMap.impactLight();
      const tracks = useCreateReleaseDraftStore.getState().tracks;
      const rawTitles = tracks.map((t) => t.title);
      const hasAnyTrackTitle = rawTitles.some((t) => t.trim().length > 0);
      const links = useCreateReleaseDraftStore.getState().releaseArtistLinks;
      const meta: ReleaseMetadata = {
        primaryArtist: data.primaryArtist,
        releaseTitle: data.releaseTitle,
        trackTitles: hasAnyTrackTitle ? rawTitles : undefined,
        language: data.language,
        releaseArtistLinks: links
      };
      const dsp = validateMetadata(meta);
      if (!dsp.isValid) {
        hapticMap.notificationError();
        toast.error(
          dsp.errors[0] ??
            "Метаданные не проходят базовую проверку. Исправьте поля с подсказкой."
        );
        return;
      }
      setMetadata(data);
      const saved = await saveDraftAction(data);
      if (!saved.ok) {
        hapticMap.notificationError();
        toast.error(saved.message);
        return;
      }
      router.push("/create/assets");
    } catch (error) {
      hapticMap.notificationError();
      logClientError({
        error,
        screenName: "CreateMetadata_submit",
        route: "/create/metadata"
      });
      toast.error("Не удалось перейти к шагу обложки. Попробуйте ещё раз.");
    }
  }, [router, setMetadata]);

  const onInvalid = useCallback((formErrors: FieldErrors<CreateMetadata>) => {
    hapticMap.notificationError();
    toast.error(firstRhfErrorMessage(formErrors));
  }, []);

  /** Сколько обязательных полей паспорта ещё пусто — подсказка под закреплённой кнопкой. */
  const missingFields = (
    [
      [values.primaryArtist, "артист"],
      [values.releaseTitle, "название"],
      [values.genre, "жанр"],
      [values.language, "язык"],
      [values.releaseDate, "дата"],
      [values.authorFullName, "ФИО"],
      [values.musicAuthor, "автор бита"],
      [values.licenseType, "условия бита"],
      [values.tiktokStart, "отрывок для TikTok"]
    ] as const
  )
    .filter(([v]) => !(typeof v === "string" ? v.trim() : v))
    .map(([, label]) => label);
  const missingRequired = missingFields.length;
  /** Называем поля словами: «осталось 8 полей» не говорит, куда смотреть. */
  const missingNote =
    missingRequired === 0
      ? "Всё заполнено"
      : missingRequired <= 3
        ? `Осталось: ${missingFields.join(", ")}`
        : `Осталось ${missingRequired} ${pluralRu(missingRequired, ["поле", "поля", "полей"])}: ${missingFields.slice(0, 3).join(", ")}…`;

  const canProceed =
    Boolean(values.primaryArtist?.trim()) &&
    Boolean(values.releaseTitle?.trim()) &&
    Boolean(values.genre?.trim()) &&
    Boolean(values.language);

  return (
    <CreateShell>
      <div>
        {isHydrating ? (
          <MetadataSkeleton />
        ) : (
          <form
            id="create-metadata-form"
            onSubmit={handleSubmit(onSubmit, onInvalid)}
            onBlurCapture={() => {
              flushPassportToZustand();
              flushPassportToServerNow();
            }}
            className="flex flex-col gap-6"
          >
            {hydrateError && (
              <p role="alert" className="glass-card break-words border-l-[3px] border-l-omf-red px-3 py-2.5 text-[14px] leading-relaxed text-omf-ink">
                {hydrateError}
              </p>
            )}
            <DraftOfferBanner
              draftId={draftOfferId}
              onContinue={(id) => {
                setDraftOfferId(null);
                router.push(`/create/metadata?releaseId=${id}`);
              }}
              onDismiss={() => setDraftOfferId(null)}
            />
            <section aria-labelledby="meta-about" className="flex flex-col gap-4">
              <div className="flex items-center gap-4">
                {/* Живое превью: имя и название сразу видны так, как на обложке. */}
                <span
                  aria-hidden
                  className="flex h-[88px] w-[88px] shrink-0 flex-col justify-end overflow-hidden rounded-[16px] p-2.5"
                  style={{ background: "linear-gradient(150deg, var(--omf-surface-2), color-mix(in srgb, var(--omf-ultra) 35%, var(--omf-surface)))" }}
                >
                  <span className="block truncate text-[12px] font-bold leading-tight text-omf-ink">
                    {values.primaryArtist?.trim() || "Артист"}
                  </span>
                  <span className="block truncate text-[11px] leading-tight text-omf-graphite">
                    {values.releaseTitle?.trim() || "Название"}
                  </span>
                </span>
                <span className="min-w-0">
                  <h2 id="meta-about" className="text-[22px] font-bold leading-tight tracking-[-0.03em] text-omf-ink">
                    О релизе
                  </h2>
                  <p className="mt-1 text-[14px] text-omf-graphite">Так релиз увидят на площадках</p>
                </span>
              </div>

              <ReleaseTypeField
                value={values.releaseType}
                errorMessage={errors.releaseType?.message}
                onSelect={(releaseType) =>
                  setValue("releaseType", releaseType, { shouldValidate: true, shouldDirty: true, shouldTouch: true })
                }
              />

              <MetadataTextField
                name="primaryArtist"
                control={control}
                label="Артист на обложке"
                placeholder="Имя на обложке"
                warning={guidelineFieldFlags.primaryArtist}
              />

              <MetadataTextField
                name="releaseTitle"
                control={control}
                label="Название"
                placeholder="Основное название релиза"
                warning={guidelineFieldFlags.releaseTitle}
              />

              <GenreField
                value={values.genre}
                errorMessage={errors.genre?.message}
                onSelect={(genre) =>
                  setValue("genre", genre, { shouldValidate: true, shouldDirty: true, shouldTouch: true })
                }
              />

              <MetadataSelectField
                label="Язык"
                errorMessage={errors.language?.message}
                {...register("language")}
                selectClassName={borderForField(Boolean(errors.language), touchedFields.language, dirtyFields.language)}
              >
                {PERFORMANCE_LANGUAGE_OPTIONS.map((code) => (
                  <option key={code} value={code}>
                    {PERFORMANCE_LANGUAGE_LABELS[code]}
                  </option>
                ))}
              </MetadataSelectField>

              <ReleaseDateField control={control} />

              <WizardToggleRow
                id="meta-explicit"
                label="Есть мат"
                hint={
                  values.releaseType === "single"
                    ? "Площадки поставят пометку E"
                    : "На шаге «Треки» отметишь, в каких именно"
                }
                checked={Boolean(values.explicit)}
                onChange={(next) =>
                  setValue("explicit", next, { shouldValidate: true, shouldDirty: true, shouldTouch: true })
                }
              />
              <input type="hidden" {...register("label")} />
            </section>

            <section aria-labelledby="meta-rights" className="flex flex-col gap-4">
              <h2 id="meta-rights" className="text-[15px] font-semibold tracking-[-0.01em] text-omf-ink">
                Авторство и права
              </h2>
              <MetadataTextField
                name="authorFullName"
                control={control}
                label="ФИО артиста, как в паспорте"
                placeholder="Иванов Иван Иванович"
                hint="Если артистов несколько, через запятую"
              />

              <MetadataTextField
                name="musicAuthor"
                control={control}
                label="Автор бита"
                placeholder="Петров Пётр Петрович"
                hint="ФИО битмейкера. Если знаешь только ник, напиши ник"
              />

              <MetadataSelectField
                label="Бит"
                errorMessage={errors.licenseType?.message}
                {...register("licenseType")}
                selectClassName={borderForField(Boolean(errors.licenseType), touchedFields.licenseType, dirtyFields.licenseType)}
              >
                <option value="" disabled hidden>
                  —
                </option>
                {LICENSE_TYPE_VALUES.map((v) => (
                  <option key={v} value={v}>
                    {LICENSE_TYPE_LABELS[v]}
                  </option>
                ))}
              </MetadataSelectField>

              <MetadataTextField
                name="tiktokStart"
                control={control}
                label="Отрывок для TikTok и Reels начинается с"
                placeholder="0:45"
              />

              <ArtistProfileLinksSection />
            </section>

            <WizardActionBar
              note={missingNote}
            >
              <button
                type="submit"
                form="create-metadata-form"
                disabled={!canProceed || isSubmitting}
                className="create-flow-submit-target omf-btn-primary h-[52px] w-full text-[16px] font-medium"
              >
                <BusyLabel busy={isSubmitting} busyText="Сохраняем…">Дальше: обложка</BusyLabel>
              </button>
            </WizardActionBar>
          </form>
        )}
      </div>
    </CreateShell>
  );
}

export default function CreateMetadataPage() {
  return (
    <Suspense fallback={null}>
      <CreateMetadataPageInner />
    </Suspense>
  );
}

