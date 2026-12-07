"use client";

import Image from "next/image";
import { ReleaseSleeve } from "@/components/ReleaseSleeve";
import { StatusRing } from "@/components/library/StatusRing";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { BlurFade } from "@/components/magicui/blur-fade";
import { BorderBeam } from "@/components/magicui/border-beam";
import { AnimatedShinyText } from "@/components/magicui/animated-shiny-text";
import type { NextStepKind } from "@/lib/release-next-step";
import type { CanonicalReleaseStatus } from "@/lib/release-status";
import { cn } from "@/lib/utils";

export type ReleaseRowProps = {
  id: string;
  title: string;
  artist?: string | null;
  coverUrl?: string | null;
  kind: NextStepKind;
  /** Статус релиза — бейдж под названием. */
  status?: CanonicalReleaseStatus;
  /** Одна строка статуса под названием (цвет по смыслу). */
  statusLine: { text: string; className: string };
  priority?: boolean;
  busy?: boolean;
  /** Решение модератора, которое ещё не открывали. */
  isNew?: boolean;
  /** Порядок в списке: строки появляются каскадом. */
  index?: number;
  onClick: () => void;
};

/**
 * Карточка релиза: обложка, под ней — та же обложка размытым фоном (у каждого релиза свой цвет карточки),
 * название, статус-бейдж, следующий шаг и кольцо пройденного пути.
 */
export function ReleaseRow({
  id,
  title,
  artist,
  coverUrl,
  kind,
  status,
  statusLine,
  priority,
  busy,
  isNew,
  index = 0,
  onClick
}: ReleaseRowProps) {
  const blurSrc = coverUrl || null;
  /** Релиз у модератора: по рамке бежит луч, строка статуса переливается — видно, что процесс идёт. */
  const live = status === "processing";
  return (
    <BlurFade delay={Math.min(index, 8) * 0.05} offset={8}>
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      className={cn(
        "omf-focus omf-card library-release-row relative isolate grid w-full grid-cols-[68px_1fr_44px] items-center gap-3.5 overflow-hidden p-3 text-left transition-transform duration-150 active:scale-[0.98]",
        busy && "opacity-60"
      )}
    >
      {blurSrc ? (
        <span className="pointer-events-none absolute inset-0 -z-10" aria-hidden>
          <Image
            src={blurSrc}
            alt=""
            fill
            sizes="96px"
            unoptimized={blurSrc.startsWith("blob:") || blurSrc.startsWith("data:")}
            className="scale-[1.6] object-cover opacity-45 blur-2xl saturate-[1.6]"
          />
          <span className="absolute inset-0 bg-[linear-gradient(90deg,transparent,var(--omf-surface)_75%)]" />
        </span>
      ) : null}
      <span className="relative block w-[68px]">
        <ReleaseSleeve seed={id} title={title} artist={artist} coverUrl={coverUrl} size="thumb" priority={priority} />
        {isNew ? (
          <span
            className="absolute -right-1 -top-1 h-3.5 w-3.5 rounded-full border-2 border-[var(--omf-surface)]"
            style={{ background: "var(--omf-accent-gradient)" }}
            aria-label="Новое решение по релизу"
          />
        ) : null}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[16px] font-semibold tracking-[-0.01em] text-omf-ink">{title}</span>
        {status ? <StatusBadge status={status} className="mt-1.5" /> : null}
        {live && !busy ? (
          <AnimatedShinyText className="mt-1.5 block truncate text-[13px]">{statusLine.text}</AnimatedShinyText>
        ) : (
          <span className={cn("mt-1.5 block truncate text-[13px]", busy ? "text-omf-graphite" : statusLine.className)}>
            {busy ? "Открываем…" : statusLine.text}
          </span>
        )}
      </span>
      <StatusRing kind={kind} />
      {live ? <BorderBeam size={64} duration={7} colorFrom="#f5d90a" colorTo="#8a7cf0" borderWidth={1.5} /> : null}
    </button>
    </BlurFade>
  );
}
