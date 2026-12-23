"use client";

import { useState } from "react";
import Link from "next/link";
import { Archive, Check, Copy, Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import { ReleaseSleeve } from "@/components/ReleaseSleeve";
import { hapticMap } from "@/lib/haptic-map";
import { adminReleaseHref } from "@/lib/admin-nav";
import { formatAgoRu } from "@/lib/admin-release-metadata";
import { DSP_REVIEW_DAYS_TEXT } from "@/lib/release-next-step";
import { cn } from "@/lib/utils";
import { adminDownloadToDisk } from "@/features/admin/download";
import { sendReleaseToColleagues } from "@/features/admin/actions";
import { useIsTelegramMiniApp } from "@/lib/hooks/useIsTelegramMiniApp";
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
  /** null — обычный список, иначе выбираем релизы для выгрузки. */
  const [picked, setPicked] = useState<string[] | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const inTelegram = useIsTelegramMiniApp();
  if (rows.length === 0) return null;
  // Во вкладке — по ближайшей дате выхода: ссылка нужнее тем, кто выходит раньше. Без даты — в конце.
  const ordered = asTab
    ? [...rows].sort((a, b) => (a.release_date ?? "9999").localeCompare(b.release_date ?? "9999"))
    : rows;
  const visible = expanded || asTab ? ordered : ordered.slice(0, COLLAPSED_COUNT);

  const pickedRows = rows.filter((r) => picked?.includes(r.id));

  /** По одному релизу за раз: каждый архив большой, все сразу не поместились бы в память сервера. */
  const runPicked = async (action: (r: AdminAwaitingLinkRelease) => Promise<unknown>, done: string) => {
    const failed: string[] = [];
    for (const [i, r] of pickedRows.entries()) {
      setProgress(`${i + 1} из ${pickedRows.length}`);
      try {
        await action(r);
      } catch {
        failed.push(r.id);
      }
    }
    setProgress(null);
    if (failed.length > 0) {
      hapticMap.notificationError();
      // Выбранными остались только те, что не вышли: можно сразу повторить.
      setPicked(failed);
      toast.error(`Не получилось: ${failed.length} из ${pickedRows.length}. Они остались выбранными`);
      return;
    }
    hapticMap.notificationSuccess();
    setPicked(null);
    toast.success(`${done}: ${pickedRows.length}`);
  };
  const downloadPicked = () =>
    runPicked(
      (r) => adminDownloadToDisk(`/api/admin/releases/${r.id}/bundle`, `${r.artist_name} - ${r.title}.zip`),
      "Архивы скачаны"
    );
  const sendPicked = () => runPicked((r) => sendReleaseToColleagues(r.id), "Формы и архивы отправлены");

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
      {rows.length > 1 ? (
        <button
          type="button"
          disabled={progress != null}
          onClick={() => {
            hapticMap.impactLight();
            setPicked((p) => (p ? null : []));
          }}
          className="omf-focus mt-1 rounded-full py-1.5 text-[14px] text-omf-ultra-text hover:text-omf-ink disabled:opacity-50"
        >
          {picked ? "Отмена" : "Выгрузить несколько"}
        </button>
      ) : null}
      {picked ? (
        <div className="mt-1 space-y-2">
          <p className="text-[13px] tabular-nums text-omf-graphite" aria-live="polite">
            {progress ? `Готовим ${progress}` : `Выбрано: ${pickedRows.length}`}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={pickedRows.length === 0 || progress != null}
              onClick={() => void sendPicked()}
              className="omf-btn-secondary h-11 flex-1 gap-2 whitespace-nowrap px-3 text-[14px] disabled:opacity-50"
            >
              {progress ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}
              Прислать в Telegram
            </button>
            {/* В Telegram файл открывается во внешнем браузере, несколько подряд он не откроет. */}
            {inTelegram ? null : (
              <button
                type="button"
                disabled={pickedRows.length === 0 || progress != null}
                onClick={() => void downloadPicked()}
                className="omf-btn-secondary h-11 flex-1 gap-2 whitespace-nowrap px-3 text-[14px] disabled:opacity-50"
              >
                <Archive className="h-4 w-4" aria-hidden />
                Скачать архивы
              </button>
            )}
          </div>
        </div>
      ) : null}
      <ul className="mt-3 flex flex-col gap-3">
        {visible.map((r) => (
          <li key={r.id} className="omf-card p-3.5">
            {picked ? (
              <button
                type="button"
                role="checkbox"
                aria-checked={picked.includes(r.id)}
                aria-label={`Выбрать «${r.title}»`}
                disabled={progress != null}
                onClick={() => {
                  hapticMap.impactLight();
                  setPicked((p) => (p?.includes(r.id) ? p.filter((id) => id !== r.id) : [...(p ?? []), r.id]));
                }}
                className="omf-focus mb-3 flex w-full items-center gap-2.5 rounded-[10px] text-left text-[14px] text-omf-graphite"
              >
                <span
                  className={cn(
                    "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border",
                    picked.includes(r.id) ? "border-omf-green bg-omf-green text-white" : "border-omf-line"
                  )}
                  aria-hidden
                >
                  {picked.includes(r.id) ? <Check className="h-4 w-4" /> : null}
                </span>
                {picked.includes(r.id) ? "Выбран" : "Выбрать"}
              </button>
            ) : null}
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
