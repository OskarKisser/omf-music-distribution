"use client";

import { AlertTriangle, RotateCw } from "lucide-react";
import { cn } from "@/lib/utils";

type ErrorStateProps = {
  title: string;
  text?: string | null;
  /** Повторить загрузку. Без него — только сообщение. */
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
};

/** Ошибка загрузки раздела: стеклянная карточка, понятная причина и «Повторить». */
export function ErrorState({ title, text, onRetry, retryLabel = "Повторить", className }: ErrorStateProps) {
  return (
    <div role="alert" className={cn("glass-card flex flex-col gap-3 p-4", className)}>
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--omf-red)_14%,transparent)] text-omf-red">
          <AlertTriangle className="h-[18px] w-[18px]" aria-hidden />
        </span>
        <span className="min-w-0 pt-0.5">
          <span className="block text-[15px] font-semibold text-omf-ink">{title}</span>
          {text ? <span className="mt-0.5 block text-[13.5px] leading-snug text-omf-graphite">{text}</span> : null}
        </span>
      </div>
      {onRetry ? (
        <button type="button" onClick={onRetry} className="omf-btn-secondary h-11 min-h-0 w-full gap-1.5 text-[14px]">
          <RotateCw className="h-4 w-4" aria-hidden />
          {retryLabel}
        </button>
      ) : null}
    </div>
  );
}
