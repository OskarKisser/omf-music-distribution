"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import { AdminEmpty } from "@/components/admin/AdminEmpty";
import { AdminTabs } from "@/components/admin/AdminTabs";
import { PullRefreshBrand } from "@/components/PullRefreshBrand";
import { ReleaseSleeve } from "@/components/ReleaseSleeve";
import { AdminModerationQueueSkeleton } from "@/components/ui/LibrarySkeleton";
import { fetchTafReleases } from "@/features/admin/taf-releases";
import { isAdminUi, isAdminUiByWebSession, peekWebAdminUi } from "@/lib/admin";
import { adminReleaseHref } from "@/lib/admin-nav";
import { errorToUserString, USER_REQUEST_TIMEOUT_MESSAGE } from "@/lib/errors";
import { hapticMap } from "@/lib/haptic-map";
import { pluralRu } from "@/lib/release-next-step";
import { SWR_LIST_OPTIONS } from "@/lib/swr-config";
import { filterTafReleases, type TafFilter, type TafRelease } from "@/lib/taf-releases";
import { getTelegramUserId, initTelegramWebApp } from "@/lib/telegram";
import { cn } from "@/lib/utils";
import { withRequestTimeout } from "@/lib/withRequestTimeout";

const LOAD_TIMEOUT_MS = 20_000;
/** Кабинет временами отвечает не с первого раза, сервер повторяет запрос сам. */
const REFRESH_TIMEOUT_MS = 120_000;
/** Список старше этого обновляем сами при открытии экрана. */
const FRESH_MS = 30 * 60 * 1000;

const FILTERS: { key: TafFilter; label: string }[] = [
  { key: "all", label: "Все" },
  { key: "live", label: "На площадках" },
  { key: "work", label: "В работе" }
];

const STAGE_CLASS: Record<TafRelease["stage"], string> = {
  live: "text-omf-green",
  work: "text-omf-yellow",
  problem: "text-omf-red",
  draft: "text-omf-graphite",
  removed: "text-omf-graphite"
};

function formatDate(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString("ru-RU", { day: "numeric", month: "short", year: "numeric" });
}

function formatSyncedAt(iso: string): string {
  return new Date(iso).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function TafReleaseRow({ row }: { row: TafRelease }) {
  const meta = [
    row.trackCount > 1 ? `${row.trackCount} ${pluralRu(row.trackCount, ["трек", "трека", "треков"])}` : null,
    row.releaseDate ? `выход ${formatDate(row.releaseDate)}` : "без даты"
  ].filter(Boolean);
  const body = (
    <>
      <div className="w-14 shrink-0">
        <ReleaseSleeve seed={row.key} title={row.title} artist={row.artist} coverUrl={row.coverUrl} size="thumb" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[16px] font-semibold leading-tight tracking-[-0.01em]">{row.title}</p>
        <p className="mt-0.5 truncate text-[13px] text-omf-graphite">{row.artist}</p>
        <p className="mt-0.5 text-[13px] text-omf-faint">
          {meta.join(" · ")}
          <span className={cn("whitespace-nowrap", STAGE_CLASS[row.stage])}> · {row.statusLabel}</span>
        </p>
        {row.upc ? <p className="mt-0.5 select-text text-[12px] tabular-nums text-omf-faint">UPC {row.upc}</p> : null}
        {row.note ? <p className="mt-1 break-words text-[13px] leading-snug text-omf-red">{row.note}</p> : null}
        {row.smartLink ? (
          <p className="mt-0.5 truncate text-[12px] text-omf-graphite">{row.smartLink.replace(/^https?:\/\//, "")}</p>
        ) : null}
      </div>
    </>
  );
  const layout = "-mx-2 flex items-start gap-3 rounded-[14px] px-2 py-3";
  return row.ourReleaseId ? (
    <Link
      href={adminReleaseHref(row.ourReleaseId, "taf")}
      className={cn("omf-focus transition-colors hover:bg-omf-surface active:bg-omf-surface", layout)}
    >
      {body}
    </Link>
  ) : (
    <div className={layout}>{body}</div>
  );
}

/** Всё, что отгружено через TAF, включая релизы, которых не было в боте. Видит только админ. */
export default function AdminTafPage() {
  const router = useRouter();
  const [userId, setUserId] = useState<number | null>(null);
  const [isAdmin, setIsAdmin] = useState(peekWebAdminUi);
  const [adminResolved, setAdminResolved] = useState(peekWebAdminUi);
  const [filter, setFilter] = useState<TafFilter>("all");
  const [query, setQuery] = useState("");

  useEffect(() => {
    initTelegramWebApp();
    setUserId(getTelegramUserId());
    setIsAdmin((prev) => prev || isAdminUi());
    void (async () => {
      const webAdmin = await isAdminUiByWebSession();
      setIsAdmin((prev) => prev || webAdmin);
      setAdminResolved(true);
    })();
  }, []);

  useEffect(() => {
    if (adminResolved && !isAdmin) router.replace("/");
  }, [adminResolved, isAdmin, router]);

  const { data, error, mutate } = useSWR(
    isAdmin ? (["admin-taf-releases"] as const) : null,
    () => withRequestTimeout(fetchTafReleases(), LOAD_TIMEOUT_MS, USER_REQUEST_TIMEOUT_MESSAGE),
    { ...SWR_LIST_OPTIONS, keepPreviousData: true }
  );
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const refresh = useCallback(async () => {
    setRefreshing(true);
    setRefreshError(null);
    try {
      const next = await withRequestTimeout(fetchTafReleases(true), REFRESH_TIMEOUT_MS, USER_REQUEST_TIMEOUT_MESSAGE);
      setRefreshError(next.syncError);
      await mutate(next, { revalidate: false });
    } catch (e) {
      setRefreshError(errorToUserString(e));
    } finally {
      setRefreshing(false);
    }
  }, [mutate]);

  const autoRefreshed = useRef(false);
  useEffect(() => {
    if (!data || autoRefreshed.current) return;
    autoRefreshed.current = true;
    if (!data.syncedAt || Date.now() - Date.parse(data.syncedAt) > FRESH_MS) void refresh();
  }, [data, refresh]);

  const all = useMemo(() => data?.rows ?? [], [data]);
  const rows = useMemo(() => filterTafReleases(all, filter, query), [all, filter, query]);
  const errorMessage = refreshError ?? errorToUserString(error);
  const firstLoad = !errorMessage && all.length === 0 && (data === undefined || refreshing);

  if (adminResolved && !isAdmin) return null;

  if (userId == null && !isAdmin && process.env.NODE_ENV === "production") {
    return (
      <div className="mx-auto max-w-lg px-1 pt-10">
        <h1 className="text-[28px] font-extrabold tracking-[-0.03em]">Релизы в TAF</h1>
        <p className="mt-2 text-[15px] text-omf-graphite">Открой приложение из Telegram, чтобы попасть в админку.</p>
      </div>
    );
  }

  return (
    <div className="mx-auto min-h-app max-w-lg px-1 pb-40 pt-6 text-omf-ink lg:max-w-3xl">
      <PullRefreshBrand onRefresh={() => void refresh()} />
      <header className="mb-5">
        <h1 className="text-[40px] font-bold leading-none tracking-[-0.05em]">Модерация</h1>
      </header>
      <AdminTabs active="history" />
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[20px] font-bold tracking-[-0.02em]">Релизы в TAF</h2>
          {data?.syncedAt ? (
            <p className="mt-0.5 text-[13px] text-omf-graphite">Обновлено {formatSyncedAt(data.syncedAt)}</p>
          ) : null}
        </div>
        <button
          type="button"
          disabled={refreshing}
          onClick={() => {
            hapticMap.impactLight();
            void refresh();
          }}
          className="omf-focus min-h-[36px] shrink-0 rounded-full bg-omf-surface-2 px-3.5 text-[14px] font-medium disabled:opacity-60"
        >
          {refreshing ? "Обновляю…" : "Обновить"}
        </button>
      </div>

      {errorMessage ? <p className="mb-4 text-[14px] text-omf-red">{errorMessage}</p> : null}
      {firstLoad ? <AdminModerationQueueSkeleton rows={4} /> : null}

      {all.length > 0 ? (
        <>
          <div className="mb-3 flex gap-1 rounded-[14px] bg-omf-surface p-1" role="tablist" aria-label="Фильтр релизов TAF">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                role="tab"
                aria-selected={filter === f.key}
                onClick={() => {
                  hapticMap.impactLight();
                  setFilter(f.key);
                }}
                className={cn(
                  "omf-focus min-h-[36px] flex-1 whitespace-nowrap rounded-[10px] px-2 text-[14px] font-medium transition-colors",
                  filter === f.key ? "bg-omf-surface-2 text-omf-ink" : "text-omf-graphite hover:text-omf-ink"
                )}
              >
                {f.label}
                <span className="ml-1 tabular-nums opacity-60">{filterTafReleases(all, f.key, "").length}</span>
              </button>
            ))}
          </div>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Артист, название, UPC или ISRC"
            aria-label="Поиск по релизам TAF"
            className="omf-focus mb-2 h-11 w-full rounded-[14px] bg-omf-surface px-3.5 text-[16px] text-omf-ink placeholder:text-omf-faint focus:outline-none focus:ring-1 focus:ring-omf-ultra"
          />
        </>
      ) : null}

      {data?.syncedAt && !refreshing && all.length === 0 ? <AdminEmpty title="Пока пусто" text="В кабинете TAF нет релизов." /> : null}
      {all.length > 0 && rows.length === 0 ? (
        <p className="glass-card px-4 py-3.5 text-[14px] text-omf-graphite">Ничего не нашлось. Поменяй фильтр или запрос.</p>
      ) : null}
      <ul className="flex flex-col divide-y divide-[var(--omf-line)]">
        {rows.map((row) => (
          <li key={row.key}>
            <TafReleaseRow row={row} />
          </li>
        ))}
      </ul>
    </div>
  );
}
