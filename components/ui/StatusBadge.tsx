import type { CanonicalReleaseStatus } from "@/lib/release-status";
import { cn } from "@/lib/utils";

type BadgeStyle = { label: string; color: string; live?: boolean };

const BADGES: Record<CanonicalReleaseStatus, BadgeStyle | null> = {
  draft: { label: "Черновик", color: "var(--omf-graphite)" },
  pending: { label: "Не отправлен", color: "var(--omf-ultra-text)" },
  processing: { label: "На проверке", color: "var(--omf-yellow-text)", live: true },
  ready: { label: "Принят", color: "var(--omf-green)" },
  failed: { label: "Отклонён", color: "var(--omf-red)" },
  removed: { label: "Удалён", color: "var(--omf-faint)" },
  unknown: null
};

/**
 * Статус-бейдж: «таблетка» с цветной точкой на полупрозрачном фоне своего цвета.
 * «На проверке» — точка пульсирует: процесс идёт.
 */
export function StatusBadge({ status, className }: { status: CanonicalReleaseStatus; className?: string }) {
  const badge = BADGES[status];
  if (!badge) return null;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-[3px] text-[11px] font-semibold leading-none",
        className
      )}
      style={{
        color: badge.color,
        background: `color-mix(in srgb, ${badge.color} 15%, transparent)`,
        boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${badge.color} 22%, transparent)`
      }}
    >
      <span className="relative flex h-1.5 w-1.5" aria-hidden>
        {badge.live ? (
          <span
            className="absolute inset-0 animate-ping rounded-full opacity-70 motion-reduce:animate-none"
            style={{ background: badge.color }}
          />
        ) : null}
        <span className="relative h-1.5 w-1.5 rounded-full" style={{ background: badge.color }} />
      </span>
      {badge.label}
    </span>
  );
}
