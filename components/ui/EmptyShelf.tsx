"use client";

import type { ReactNode } from "react";
import { Disc3, type LucideIcon } from "lucide-react";
import { Ripple } from "@/components/magicui/ripple";
import { BlurFade } from "@/components/magicui/blur-fade";

type EmptyShelfProps = {
  /** Устарело: наклейки больше нет, оставлено для совместимости вызовов. */
  sticker?: string;
  title: string;
  text: string;
  /** Что произойдёт дальше, по шагам (2–3 коротких строки). */
  steps?: string[];
  action?: ReactNode;
  /** Иконка в центре (по умолчанию — диск). */
  icon?: LucideIcon;
  /** Своя иллюстрация вместо иконки с кругами (орбиты площадок, лучи и т. п.). */
  visual?: ReactNode;
};

/**
 * Пустой раздел: иконка, от которой расходятся круги (Magic UI Ripple), одна мысль и путь до первого результата.
 */
export function EmptyShelf({ title, text, steps, action, icon: Icon = Disc3, visual }: EmptyShelfProps) {
  return (
    <div className="pt-2">
      {visual ?? (
        <div className="relative -mx-4 flex h-[200px] items-center justify-center overflow-hidden" aria-hidden>
          <Ripple mainCircleSize={110} numCircles={5} />
          <span className="relative flex h-[76px] w-[76px] items-center justify-center rounded-[22px] bg-[var(--omf-surface-2)] shadow-[var(--omf-shadow-lift)]">
            <Icon className="h-8 w-8 text-[var(--omf-ultra-text)]" strokeWidth={1.6} />
          </span>
        </div>
      )}

      <BlurFade delay={0.05}>
        <p className="mt-2 text-center text-[20px] font-bold tracking-[-0.02em]">{title}</p>
        <p className="mx-auto mt-1.5 max-w-[34ch] text-center text-[14px] leading-relaxed text-omf-graphite">{text}</p>
      </BlurFade>

      {steps && steps.length > 0 ? (
        <BlurFade delay={0.12}>
          <ol className="glass-card mt-6 divide-y divide-[var(--omf-line)] px-4 py-0">
            {steps.map((step, i) => (
              <li key={step} className="flex items-center gap-3 py-3 text-[14px] leading-snug">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--omf-accent-soft)] text-[12px] font-semibold tabular-nums text-[var(--omf-ultra-text)]">
                  {i + 1}
                </span>
                {step}
              </li>
            ))}
          </ol>
        </BlurFade>
      ) : null}

      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}
