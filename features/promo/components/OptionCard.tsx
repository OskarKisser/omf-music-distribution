"use client";

import type { ReactNode } from "react";
import { hapticMap } from "@/lib/haptic-map";
import { cn } from "@/lib/utils";

/** Выбор из нескольких вариантов: карточка-кнопка с отметкой выбранного. */
export function OptionCard({
  selected,
  onSelect,
  title,
  text,
  media,
  compact
}: {
  selected: boolean;
  onSelect: () => void;
  title: string;
  text?: string;
  media?: ReactNode;
  compact?: boolean;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={() => {
        hapticMap.selectionChanged();
        onSelect();
      }}
      className={cn(
        "omf-focus flex w-full flex-col overflow-hidden rounded-control border text-left transition-colors",
        selected ? "border-omf-ultra bg-[var(--omf-accent-soft)]" : "border-omf-line bg-omf-surface",
        compact ? "min-h-[52px] justify-center px-4 py-2.5" : ""
      )}
    >
      {media}
      <span className={cn("block", compact ? "" : "px-3.5 py-3")}>
        <span className="block text-[15px] font-semibold text-omf-ink">{title}</span>
        {text ? <span className="mt-0.5 block text-[12.5px] leading-snug text-omf-graphite">{text}</span> : null}
      </span>
    </button>
  );
}
