"use client";

import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { AuthGuard } from "@/components/AuthGuard";
import { PitchingReleaseCard } from "@/components/PitchingReleaseCard";
import { PullRefreshBrand } from "@/components/PullRefreshBrand";
import { ScreenHeader } from "@/components/ScreenHeader";
import { LibraryReleaseSkeletonGrid } from "@/components/ui/LibrarySkeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { PitchBeams } from "@/components/ui/PlatformVisuals";
import { EmptyShelf } from "@/components/ui/EmptyShelf";
import { fetchPressKits } from "@/features/pitching/api";
import { useReleases } from "@/lib/hooks/useReleases";
import { isPitchingOpen, type PressKit } from "@/lib/press-kit";
import { SWR_LIST_OPTIONS } from "@/lib/swr-config";
import { getReleaseDisplayTitle } from "@/repositories/releases.repo";
import { normalizeReleaseStatus } from "@/lib/release-status";

const PITCH_PLACES = ["Яндекс Музыка", "Сберзвук", "VK Музыка"];

function PitchingPageInner() {
  const { authReady, userId, releases, isBootstrapping, error, mutate: reloadReleases } = useReleases();

  const open = useMemo(
    () =>
      releases
        .filter((r) => isPitchingOpen(r.status, r.smart_link))
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()),
    [releases]
  );
  const ids = useMemo(() => open.map((r) => r.id), [open]);
  /** Релиз на проверке — подсказываем, что он скоро появится в питчинге. */
  const waiting = releases.find((r) => normalizeReleaseStatus(r.status) === "processing");
  const waitingTitle = waiting ? getReleaseDisplayTitle(waiting) || "Релиз" : null;

  const {
    data: kits,
    error: kitsError,
    isLoading: kitsLoading,
    mutate
  } = useSWR(ids.length > 0 ? (["press-kits", ids.join(",")] as const) : null, () => fetchPressKits(ids), SWR_LIST_OPTIONS);
  const kitById = useMemo(() => new Map((kits ?? []).map((k) => [k.release_id, k])), [kits]);

  const [openId, setOpenId] = useState<string | null>(null);

  const onSaved = (kit: PressKit | null) => {
    if (!kit) return;
    void mutate((prev) => [...(prev ?? []).filter((k) => k.release_id !== kit.release_id), kit], {
      revalidate: false
    });
  };

  const showSkeleton = !authReady || userId == null || isBootstrapping || (ids.length > 0 && kitsLoading);
  const loadError = error ?? kitsError;

  return (
    <div className="mx-auto min-h-app w-full max-w-lg px-1 pb-40 pt-6 text-omf-ink">
      <PullRefreshBrand />
      <ScreenHeader title="Питчинг" intro="Покажем трек редакторам плейлистов. От тебя пара предложений о треке и фото." />
      <div className="-mt-2 mb-6 flex flex-wrap gap-2" aria-label="Куда отправляем">
        {PITCH_PLACES.map((p) => (
          <span key={p} className="rounded-full bg-omf-surface px-3 py-1.5 text-[13px] text-omf-graphite">
            {p}
          </span>
        ))}
      </div>

      {loadError ? (
        <ErrorState
          className="mb-4"
          title="Не удалось загрузить релизы"
          text={loadError instanceof Error ? loadError.message : null}
          onRetry={() => {
            void reloadReleases(undefined, { revalidate: true });
            void mutate();
          }}
        />
      ) : null}

      {showSkeleton ? (
        <LibraryReleaseSkeletonGrid count={3} variant="rows" />
      ) : open.length === 0 ? (
        <EmptyShelf
          visual={<PitchBeams />}
          title="Пока нечего питчить"
          text="Релиз появится здесь, когда модератор его выпустит и пришлёт ссылку BandLink."
          steps={["Дождись выхода релиза и ссылки", "Заполни пресс-релиз", "Мы покажем трек редакторам площадок"]}
          action={
            <Link href="/library" className="omf-btn-secondary w-full">
              К моим релизам
            </Link>
          }
        />
      ) : (
        <section aria-labelledby="pitch-open">
          <h2 id="pitch-open" className="mb-2 text-[13px] font-medium text-omf-faint">
            Можно отправить
          </h2>
        <div className="flex flex-col gap-2.5">
          {open.map((r) => (
            <PitchingReleaseCard
              key={r.id}
              releaseId={r.id}
              title={getReleaseDisplayTitle(r)}
              artist={(r.artist_name ?? "").trim() || "Артист"}
              coverUrl={r.artwork_url}
              kit={kitById.get(r.id) ?? null}
              open={openId === r.id}
              onToggle={() => setOpenId((cur) => (cur === r.id ? null : r.id))}
              onSaved={onSaved}
            />
          ))}
        </div>
        </section>
      )}
      {!showSkeleton && waitingTitle ? (
        <p className="mt-6 rounded-[16px] bg-omf-surface px-4 py-3 text-[14px] leading-snug text-omf-graphite">
          «{waitingTitle}» появится здесь, когда модератор его примет.
        </p>
      ) : null}
    </div>
  );
}

export default function PitchingPage() {
  return (
    <AuthGuard>
      <Suspense
        fallback={
          <div className="min-h-app px-1 pb-40 pt-6">
            <div className="mx-auto max-w-lg space-y-6">
              <div className="h-24 skeleton-shimmer-bg rounded-[20px]" />
              <LibraryReleaseSkeletonGrid count={3} variant="rows" />
            </div>
          </div>
        }
      >
        <PitchingPageInner />
      </Suspense>
    </AuthGuard>
  );
}
