"use client";

import { AnimatedNumber } from "@/components/ui/AnimatedNumber";
import { cn } from "@/lib/utils";

type Stat = { label: string; value: number; tone?: "accent" | "yellow" | "green" };

/**
 * Полоса цифр над списком: всего релизов, на проверке, принято. Цифры докручиваются при появлении.
 * Первая карточка — с акцентным градиентом, остальные — стекло.
 */
export function LibraryStats({ total, processing, ready }: { total: number; processing: number; ready: number }) {
  const stats: Stat[] = [
    { label: "Всего релизов", value: total, tone: "accent" },
    { label: "На проверке", value: processing, tone: "yellow" },
    { label: "Приняты", value: ready, tone: "green" }
  ];
  return (
    <dl className="mb-6 grid grid-cols-3 gap-2.5">
      {stats.map((s, i) => (
        <div
          key={s.label}
          style={{ ["--i" as string]: i }}
          className={cn(
            "omf-rise relative flex min-h-[88px] flex-col justify-between overflow-hidden rounded-[20px] p-3",
            s.tone === "accent" ? "text-white shadow-[var(--omf-accent-glow)]" : "glass-card"
          )}
        >
          {s.tone === "accent" ? (
            <span className="absolute inset-0 -z-0" style={{ background: "var(--omf-accent-gradient)" }} aria-hidden />
          ) : null}
          <dt
            className={cn(
              "relative text-[12px] font-medium leading-tight",
              s.tone === "accent" ? "text-white/80" : "text-omf-graphite"
            )}
          >
            {s.label}
          </dt>
          <dd className="relative mt-2 flex items-center gap-1.5 text-[26px] font-bold leading-none tracking-[-0.03em]">
            {s.tone === "yellow" || s.tone === "green" ? (
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ background: s.tone === "yellow" ? "var(--omf-yellow)" : "var(--omf-green)" }}
                aria-hidden
              />
            ) : null}
            <AnimatedNumber value={s.value} />
          </dd>
        </div>
      ))}
    </dl>
  );
}
