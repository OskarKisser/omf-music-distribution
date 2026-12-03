"use client";

import { useState } from "react";
import Link from "next/link";
import { Settings2 } from "lucide-react";
import useSWR from "swr";
import { PullRefreshBrand } from "@/components/PullRefreshBrand";
import { AdminTabs } from "@/components/admin/AdminTabs";
import { fetchAdminPromoOrders, type AdminPromoOrder } from "@/features/promo/admin-api";
import { MOOD_INFO, STATUS_CHIP, STYLE_INFO, formatRub } from "@/features/promo/labels";
import { useAdminGate } from "@/features/promo/useAdminGate";
import { hapticMap } from "@/lib/haptic-map";
import { useRefreshOnReturn } from "@/lib/hooks/useRefreshOnReturn";
import { PROMO_STATUS_LABEL, type PromoStatus } from "@/lib/promo/order";
import { SWR_LIST_OPTIONS } from "@/lib/swr-config";
import { cn } from "@/lib/utils";

const FILTERS: Array<{ key: PromoStatus | null; label: string }> = [
  { key: "awaiting_payment", label: "Ждут оплаты" },
  { key: "in_progress", label: "В работе" },
  { key: "ready", label: "Готовы" },
  { key: "cancelled", label: "Отменены" },
  { key: null, label: "Все" }
];

function formatDay(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("ru-RU", { day: "numeric", month: "short" });
}

function OrderRow({ o }: { o: AdminPromoOrder }) {
  const n = o.promo_snippets?.length ?? 0;
  return (
    <li>
      <Link
        href={`/admin/promo/${o.id}`}
        className="omf-focus -mx-2 flex items-center gap-3 rounded-[14px] px-2 py-2.5 transition-colors hover:bg-omf-surface active:bg-omf-surface"
      >
        {o.cover_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={o.cover_url} alt="" className="h-14 w-14 shrink-0 rounded-[10px] object-cover" loading="lazy" />
        ) : (
          <div className="h-14 w-14 shrink-0 rounded-[10px] bg-omf-surface" />
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-[16px] font-semibold leading-tight">
            #{o.id} · {o.artist} — {o.title}
          </p>
          <p className="mt-0.5 truncate text-[13px] text-omf-graphite">
            {o.style ? STYLE_INFO[o.style].title : "?"} · {o.mood ? MOOD_INFO[o.mood].title : "?"} · {n}{" "}
            {n === 1 ? "ролик" : n < 5 ? "ролика" : "роликов"}
            {o.price_rub != null ? ` · ${formatRub(o.price_rub)}` : ""}
          </p>
          <p className="mt-0.5 truncate text-[12px] text-omf-faint">
            {o.telegram_username ? `@${o.telegram_username}` : o.telegram_id ? `tg ${o.telegram_id}` : "веб"} ·{" "}
            {formatDay(o.submitted_at)}
          </p>
        </div>
        <span className={cn("shrink-0 rounded-full border px-2 py-0.5 text-[11.5px]", STATUS_CHIP[o.status])}>
          {PROMO_STATUS_LABEL[o.status]}
        </span>
      </Link>
    </li>
  );
}

/** Заказы промо-роликов: сначала те, что ждут оплаты. */
export default function AdminPromoPage() {
  const { isAdmin, resolved } = useAdminGate();
  const [filter, setFilter] = useState<PromoStatus | null>("awaiting_payment");
  const { data, error, isLoading, mutate } = useSWR(
    isAdmin ? (["admin-promo-orders", filter] as const) : null,
    () => fetchAdminPromoOrders(filter),
    { ...SWR_LIST_OPTIONS, keepPreviousData: true }
  );
  useRefreshOnReturn(() => {
    if (isAdmin) void mutate();
  });

  if (resolved && !isAdmin) return null;

  const counts = data?.counts ?? {};
  const orders = data?.orders ?? [];

  return (
    <div className="mx-auto min-h-app max-w-lg px-1 pb-40 pt-6 text-omf-ink lg:max-w-3xl">
      <PullRefreshBrand onRefresh={() => void mutate()} />
      <header className="mb-5 flex items-end justify-between gap-3">
        <div>
          <h1 className="text-[32px] font-bold leading-none tracking-[-0.045em]">Модерация</h1>
          <p className="mt-2 text-[14px] text-omf-graphite">Заказы промо-роликов</p>
        </div>
        <Link
          href="/admin/promo/settings"
          className="omf-focus flex items-center gap-1.5 rounded-control border border-omf-line px-3 py-2 text-[14px] text-omf-ink"
        >
          <Settings2 className="h-4 w-4" aria-hidden /> Цена и примеры
        </Link>
      </header>
      <AdminTabs active="promo" counts={{ promo: counts.awaiting_payment }} />

      <div className="-mx-1 mb-4 flex gap-1.5 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Статус заказа">
        {FILTERS.map((f) => {
          const n = f.key ? counts[f.key] : undefined;
          return (
            <button
              key={f.label}
              type="button"
              role="tab"
              aria-selected={filter === f.key}
              onClick={() => {
                hapticMap.selectionChanged();
                setFilter(f.key);
              }}
              className={cn(
                "omf-focus shrink-0 rounded-full border px-3 py-1.5 text-[13.5px] transition-colors",
                filter === f.key ? "border-omf-ultra bg-[rgba(47,63,224,0.13)] text-omf-ink" : "border-omf-line text-omf-graphite"
              )}
            >
              {f.label}
              {n ? <span className="ml-1 text-omf-faint">{n}</span> : null}
            </button>
          );
        })}
      </div>

      {error ? <p className="mb-3 text-[14px] text-omf-red">{error instanceof Error ? error.message : "Ошибка загрузки."}</p> : null}
      {isLoading && !data ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-[74px] animate-pulse rounded-[14px] bg-omf-surface" />
          ))}
        </div>
      ) : orders.length === 0 && !error ? (
        <p className="py-10 text-center text-[14px] text-omf-graphite">Здесь пока пусто.</p>
      ) : (
        <ul className="flex flex-col">{orders.map((o) => <OrderRow key={o.id} o={o} />)}</ul>
      )}
    </div>
  );
}
