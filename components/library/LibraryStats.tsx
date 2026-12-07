"use client";

import { NumberTicker } from "@/components/magicui/number-ticker";
import { BlurFade } from "@/components/magicui/blur-fade";

type Stat = { label: string; value: number; dot?: string };

/** Полоса цифр над списком: всего, на проверке, принято. Цифры докручиваются (Magic UI NumberTicker). */
export function LibraryStats({ total, processing, ready }: { total: number; processing: number; ready: number }) {
  const stats: Stat[] = [
    { label: "Всего релизов", value: total },
    { label: "На проверке", value: processing, dot: "var(--omf-yellow)" },
    { label: "Приняты", value: ready, dot: "var(--omf-green)" }
  ];
  return (
    <dl className="mb-5 grid grid-cols-3 gap-2.5">
      {stats.map((s, i) => (
        <BlurFade key={s.label} delay={0.05 + i * 0.05}>
          <div className="glass-card flex min-h-[84px] flex-col justify-between !rounded-[20px] p-3">
            <dt className="text-[12px] font-medium leading-tight text-omf-graphite">{s.label}</dt>
            <dd className="mt-2 flex items-center gap-1.5 text-[26px] font-bold leading-none tracking-[-0.03em] text-omf-ink">
              {s.dot ? <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: s.dot }} aria-hidden /> : null}
              <NumberTicker value={s.value} />
            </dd>
          </div>
        </BlurFade>
      ))}
    </dl>
  );
}
