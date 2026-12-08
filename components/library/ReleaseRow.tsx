"use client";

import { ChevronRight } from "lucide-react";
import { motion } from "motion/react";
import { ReleaseSleeve } from "@/components/ReleaseSleeve";
import type { NextStepKind } from "@/lib/release-next-step";
import type { CanonicalReleaseStatus } from "@/lib/release-status";
import { cn } from "@/lib/utils";

export type ReleaseRowProps = {
  id: string;
  title: string;
  artist?: string | null;
  coverUrl?: string | null;
  kind: NextStepKind;
  status?: CanonicalReleaseStatus;
  /** Одна строка статуса под названием (цвет по смыслу). */
  statusLine: { text: string; className: string };
  /** Дата выхода YYYY-MM-DD — справа вместо кольца. */
  releaseDate?: string | null;
  /** Ссылка на релиз уже есть. */
  linkReady?: boolean;
  priority?: boolean;
  busy?: boolean;
  /** Решение модератора, которое ещё не открывали. */
  isNew?: boolean;
  onClick: () => void;
};

const MONTHS = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];

export function shortReleaseDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return null;
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1] ?? ""}`.trim();
}

/** Строка релиза: обложка, название, статус точкой и словами, справа — дата выхода. */
export function ReleaseRow({
  id,
  title,
  artist,
  coverUrl,
  status,
  statusLine,
  releaseDate,
  linkReady,
  priority,
  busy,
  isNew,
  onClick
}: ReleaseRowProps) {
  const date = shortReleaseDate(releaseDate);
  const isDraft = status === "draft" || status === "pending";
  return (
    <motion.button
      type="button"
      onClick={onClick}
      disabled={busy}
      whileTap={{ scale: 0.98 }}
      className={cn("omf-focus library-release-row flex w-full items-center gap-3 py-2.5 text-left", busy && "opacity-60")}
    >
      <span className="relative block w-14 shrink-0">
        <ReleaseSleeve seed={id} title={title} artist={artist} coverUrl={coverUrl} size="thumb" priority={priority} />
        {isNew ? (
          <span
            className="absolute -right-1 -top-1 h-3.5 w-3.5 rounded-full border-2 border-[var(--omf-bg)]"
            style={{ background: "var(--omf-accent-gradient)" }}
            aria-label="Новое решение по релизу"
          />
        ) : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[16px] font-semibold tracking-[-0.01em] text-omf-ink">{title}</span>
        <span className={cn("mt-0.5 flex min-w-0 items-center gap-1.5 text-[13px]", busy ? "text-omf-graphite" : statusLine.className)}>
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" aria-hidden />
          <span className="truncate">{busy ? "Открываем…" : statusLine.text}</span>
        </span>
      </span>
      {date && !isDraft ? (
        <span className="shrink-0 text-right">
          <span className="block whitespace-nowrap text-[14px] font-medium text-omf-ink">{date}</span>
          <span className="block text-[12px] text-omf-faint">{linkReady ? "ссылка" : "выход"}</span>
        </span>
      ) : null}
      <ChevronRight className="h-4 w-4 shrink-0 text-omf-faint" aria-hidden />
    </motion.button>
  );
}
