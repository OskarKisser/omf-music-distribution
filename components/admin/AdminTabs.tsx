"use client";

import Link from "next/link";
import { hapticMap } from "@/lib/haptic-map";
import { cn } from "@/lib/utils";

/** Экран модерации, на котором стоим. Каталог — часть «Все» (ссылка оттуда), отдельной вкладки нет. */
export type AdminTab = "queue" | "history" | "catalog" | "pitching" | "promo";

type Section = "releases" | "pitching" | "promo";

const SECTIONS: { key: Section; label: string; href: string }[] = [
  { key: "releases", label: "Релизы", href: "/admin" },
  { key: "pitching", label: "Питчинг", href: "/admin/pitching" },
  { key: "promo", label: "Промо", href: "/admin/promo" }
];

const RELEASE_VIEWS: { key: "new" | "all"; label: string; href: string }[] = [
  { key: "new", label: "Новые", href: "/admin" },
  { key: "all", label: "Все", href: "/admin/history" }
];

function sectionOf(tab: AdminTab): Section {
  return tab === "pitching" || tab === "promo" ? tab : "releases";
}

/**
 * Три раздела модерации: Релизы · Питчинг · Промо. В «Релизах» — Новые (проверить и дать ссылку) и Все.
 * Счётчик — сколько ждёт действия.
 */
export function AdminTabs({
  active,
  counts
}: {
  active: AdminTab;
  counts?: Partial<Record<Section, number>>;
}) {
  const section = sectionOf(active);
  const releaseView = active === "queue" ? "new" : "all";

  return (
    <>
      <nav aria-label="Разделы модерации" className="-mx-1 mb-3 flex gap-1">
        {SECTIONS.map((tab) => {
          const isActive = tab.key === section;
          const count = counts?.[tab.key];
          return (
            <Link
              key={tab.key}
              href={tab.href}
              replace
              aria-current={isActive ? "page" : undefined}
              onClick={() => hapticMap.impactLight()}
              className={cn(
                "omf-focus flex h-10 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[15px] font-medium tracking-[-0.01em] transition-colors",
                isActive ? "bg-omf-surface-2 text-omf-ink" : "text-omf-graphite hover:text-omf-ink"
              )}
            >
              {tab.label}
              {count != null && count > 0 ? (
                <span
                  className={cn(
                    "inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[12px] font-bold tabular-nums",
                    isActive
                      ? "bg-[var(--omf-accent-gradient)] text-omf-on-accent"
                      : "bg-[var(--omf-accent-soft)] text-[var(--omf-accent-gradient)]"
                  )}
                >
                  {count}
                </span>
              ) : null}
            </Link>
          );
        })}
      </nav>

      {section === "releases" ? (
        <nav aria-label="Какие релизы" className="mb-4 flex rounded-[14px] bg-omf-surface p-[3px] shadow-[inset_0_0_0_1px_var(--omf-line)]">
          {RELEASE_VIEWS.map((v) => {
            const isActive = v.key === releaseView;
            return (
              <Link
                key={v.key}
                href={v.href}
                replace
                aria-current={isActive ? "page" : undefined}
                onClick={() => hapticMap.impactLight()}
                className={cn(
                  "omf-focus flex h-[34px] flex-1 items-center justify-center rounded-[11px] text-[14px] font-medium transition-colors",
                  isActive ? "bg-omf-surface-2 text-omf-ink" : "text-omf-graphite hover:text-omf-ink"
                )}
              >
                {v.label}
              </Link>
            );
          })}
        </nav>
      ) : null}
    </>
  );
}
