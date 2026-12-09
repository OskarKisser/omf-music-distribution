"use client";

import { useState } from "react";
import Link from "next/link";
import { Copy } from "lucide-react";
import { ReleaseSleeve } from "@/components/ReleaseSleeve";
import { hapticMap } from "@/lib/haptic-map";
import { adminReleaseHref } from "@/lib/admin-nav";
import { formatAgoRu } from "@/lib/admin-release-metadata";
import { DSP_REVIEW_DAYS_TEXT } from "@/lib/release-next-step";
import { cn } from "@/lib/utils";
import type { AdminAwaitingLinkRelease } from "@/types/admin";
import { formatReleaseDateDayMonthRu } from "@/lib/admin-release-publish";

const COLLAPSED_COUNT = 5;

/** Принятые релизы без ссылки на пресейв: дольше всех ждущие сверху. */
export function AdminAwaitingLinkList({
  rows,
  onAddLink,
  asTab = false
}: {
  rows: AdminAwaitingLinkRelease[];
  onAddLink: (releaseId: string) => void;
  /** Отдельная вкладка «Ждут ссылку»: без своего заголовка и без сворачивания. */
  asTab?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  if (rows.length === 0) return null;
  // Во вкладке — по ближайшей дате выхода: ссылка нужнее тем, кто выходит раньше. Без даты — в конце.
  const ordered = asTab
    ? [...rows].sort((a, b) => (a.release_date ?? "9999").localeCompare(b.release_date ?? "9999"))
    : rows;
  const visible = expanded || asTab ? ordered : ordered.slice(0, COLLAPSED_COUNT);

  return (
    <section className={asTab ? undefined : "mt-10"} aria-label="Ждут ссылку">
      {asTab ? null : (
        <h2 className="text-[17px] font-bold tracking-tight">
          Дать ссылку <span className="font-medium text-omf-graphite">· {rows.length}</span>
        </h2>
      )}
      <p className={cn("text-[13px] leading-snug text-omf-graphite", asTab ? "" : "mt-0.5")}>
        Когда площадки выдадут UPC, сделай ссылку BandLink и добавь её сюда. Обычно {DSP_REVIEW_DAYS_TEXT}.
        {asTab ? " Ближайшие релизы сверху." : ""}
      </p>
      <ul className="mt-3 flex flex-col gap-3">
        {visible.map((r) => (
          <li key={r.id} className="omf-card p-3.5">
            <Link
              href={adminReleaseHref(r.id, asTab ? "links" : "queue")}
              className="omf-focus flex min-w-0 items-center gap-3 rounded-[10px]"
            >
              <div className="w-14 shrink-0">
                <ReleaseSleeve seed={r.id} title={r.title} artist={r.artist_name} coverUrl={r.artwork_url} size="thumb" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[16px] font-semibold leading-tight tracking-[-0.01em]">{r.title}</p>
                <p className="mt-0.5 truncate text-[13px] text-omf-graphite">
                  {r.artist_name} · принят {formatAgoRu(r.accepted_at)}
                </p>
              </div>
              {r.release_date ? (
                <span className="shrink-0 whitespace-nowrap rounded-full bg-omf-surface-2 px-2.5 py-1 text-[12px] font-medium text-omf-graphite">
                  выход {formatReleaseDateDayMonthRu(r.release_date) ?? r.release_date}
                </span>
              ) : null}
            </Link>
            <div className={cn("mt-3 grid gap-2", r.upc ? "grid-cols-[minmax(0,1fr)_auto]" : "grid-cols-1")}>
              {r.upc ? <UpcCopy upc={r.upc} /> : null}
              <button
                type="button"
                onClick={() => {
                  hapticMap.impactLight();
                  onAddLink(r.id);
                }}
                className="omf-focus h-11 whitespace-nowrap rounded-[12px] px-3.5 text-[14px] font-semibold text-omf-on-accent transition-transform active:scale-[0.97]"
                style={{ background: "var(--omf-accent-gradient)" }}
              >
                Вставить ссылку
              </button>
            </div>
          </li>
        ))}
      </ul>
      {!asTab && rows.length > COLLAPSED_COUNT ? (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="omf-focus mt-2 rounded-full py-1.5 text-[14px] text-omf-ultra-text hover:text-omf-ink"
        >
          {expanded ? "Свернуть" : `Показать все (${rows.length})`}
        </button>
      ) : null}
    </section>
  );
}

/** UPC полем: тап копирует, видно «Скопирован». */
function UpcCopy({ upc }: { upc: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard
          ?.writeText(upc)
          .then(() => {
            hapticMap.notificationSuccess();
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1600);
          })
          .catch(() => undefined);
      }}
      aria-label={`Скопировать UPC ${upc}`}
      className="omf-focus flex h-11 min-w-0 items-center justify-between gap-2 rounded-[12px] bg-omf-surface-2 px-3 text-left text-[14px]"
    >
      <span className="truncate tabular-nums text-omf-ink">{upc}</span>
      <span className="shrink-0 text-[13px] text-omf-graphite">{copied ? "Скопирован" : <Copy className="h-4 w-4" aria-hidden />}</span>
    </button>
  );
}
