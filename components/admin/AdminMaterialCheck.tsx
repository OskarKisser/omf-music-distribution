"use client";

import useSWR from "swr";
import { fetchMaterialNotes } from "@/features/admin/release-detail";

/** Проверка материала до прослушивания: тишина, перегруз, дубли, отрывок TikTok, тексты. */
export function AdminMaterialCheck({ releaseId }: { releaseId: string }) {
  const { data, error, isLoading, mutate } = useSWR(
    ["admin-material", releaseId] as const,
    () => fetchMaterialNotes(releaseId),
    { revalidateOnFocus: false, revalidateOnReconnect: false, revalidateIfStale: false, shouldRetryOnError: false }
  );

  return (
    <div className="mt-3 text-[14px] leading-snug" aria-live="polite">
      {isLoading ? (
        <p className="text-omf-graphite">Проверяем звук и тексты…</p>
      ) : error ? (
        <p className="text-omf-graphite">
          Проверка материала не удалась.{" "}
          <button type="button" onClick={() => void mutate()} className="omf-focus text-omf-ultra-text">
            Повторить
          </button>
        </p>
      ) : data && data.length > 0 ? (
        <>
          <p className="font-semibold text-omf-yellow">Обрати внимание</p>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-omf-ink">
            {data.map((note) => (
              <li key={note} className="break-words">
                {note}
              </li>
            ))}
          </ul>
        </>
      ) : data ? (
        <p className="text-omf-green">Звук и тексты проверены, замечаний нет</p>
      ) : null}
    </div>
  );
}
