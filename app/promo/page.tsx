"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Download } from "lucide-react";
import useSWR from "swr";
import { AuthGuard } from "@/components/AuthGuard";
import { PullRefreshBrand } from "@/components/PullRefreshBrand";
import { ScreenHeader } from "@/components/ScreenHeader";
import { EmptyShelf } from "@/components/ui/EmptyShelf";
import { fetchMyPromoOrders, fetchPromoCatalog, type PromoExample, type PromoOrder } from "@/features/promo/api";
import { MOOD_INFO, STATUS_CHIP, STYLE_INFO, formatRub, priceLine } from "@/features/promo/labels";
import { hapticMap } from "@/lib/haptic-map";
import { PROMO_KEEP_FILES_DAYS, PROMO_STATUS_LABEL, formatMinSec } from "@/lib/promo/order";
import { getTelegramWebApp } from "@/lib/telegram";
import { SWR_LIST_OPTIONS } from "@/lib/swr-config";
import { cn } from "@/lib/utils";

type View = "service" | "orders";

function ExampleVideo({ ex }: { ex: PromoExample }) {
  return (
    <figure className="w-[42%] shrink-0 snap-start sm:w-[30%]">
      <video
        src={ex.video_url}
        poster={ex.poster_url ?? undefined}
        className="aspect-[9/16] w-full rounded-control bg-omf-surface object-cover"
        muted
        loop
        playsInline
        autoPlay
        preload="metadata"
      />
      <figcaption className="mt-1.5 text-[12.5px] text-omf-graphite">
        {STYLE_INFO[ex.style].title} · {MOOD_INFO[ex.mood].title}
      </figcaption>
    </figure>
  );
}

/** Файл из Blob с заголовком «скачать»; в Telegram открываем во внешнем браузере. */
function downloadFile(url: string) {
  const u = new URL(url);
  u.searchParams.set("download", "1");
  hapticMap.impactLight();
  const webApp = getTelegramWebApp();
  if (webApp?.openLink) webApp.openLink(u.toString());
  else window.open(u.toString(), "_blank", "noopener,noreferrer");
}

function formatMb(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} МБ`;
}

function ReadyVideos({ order }: { order: PromoOrder }) {
  const snippets = [...(order.promo_snippets ?? [])].sort((a, b) => a.idx - b.idx);
  const results = order.promo_results ?? [];
  if (order.files_purged_at) {
    return (
      <p className="mt-2 text-[13px] text-omf-graphite">
        Файлы удалены через {PROMO_KEEP_FILES_DAYS} дней после готовности. Лёгкие версии остались в чате с ботом.
      </p>
    );
  }
  if (!results.length) return null;
  return (
    <div className="mt-3 flex flex-col gap-2">
      {snippets.map((s, n) => (
        <div key={s.idx} className="flex flex-col gap-1.5">
          <p className="text-[13px] text-omf-graphite">
            Ролик {n + 1} · {formatMinSec(s.start_sec)}–{formatMinSec(s.end_sec)}
          </p>
          <div className="grid grid-cols-2 gap-2">
            {(["full", "light"] as const).map((v) => {
              const r = results.find((x) => x.snippet_idx === s.idx && x.variant === v);
              return (
                <button
                  key={v}
                  type="button"
                  disabled={!r}
                  onClick={() => r && downloadFile(r.url)}
                  className="omf-focus flex min-h-[48px] items-center gap-2 rounded-control border border-omf-line bg-omf-bg px-3 text-left text-[14px] text-omf-ink disabled:opacity-40"
                >
                  <Download className="h-4 w-4 shrink-0 text-omf-graphite" aria-hidden />
                  <span className="min-w-0">
                    <span className="block">{v === "full" ? "Полная" : "Лёгкая"}</span>
                    {r ? <span className="block text-[12px] text-omf-graphite">{formatMb(r.bytes)}</span> : null}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function OrderCard({ order }: { order: PromoOrder }) {
  const snippets = [...(order.promo_snippets ?? [])].sort((a, b) => a.idx - b.idx);
  return (
    <article className="rounded-control border border-omf-line bg-omf-surface px-4 py-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[12.5px] text-omf-graphite">Заказ промо #{order.id}</p>
          <p className="mt-0.5 truncate text-[16px] font-semibold text-omf-ink">
            {order.artist} — {order.title}
          </p>
        </div>
        <span
          className={cn(
            "shrink-0 rounded-full border px-2.5 py-1 text-[12px] font-medium",
            STATUS_CHIP[order.status]
          )}
        >
          {PROMO_STATUS_LABEL[order.status]}
        </span>
      </div>
      <p className="mt-2 text-[13px] text-omf-graphite">
        {order.style ? STYLE_INFO[order.style].title : ""} · {order.mood ? MOOD_INFO[order.mood].title : ""} ·{" "}
        {snippets.map((s) => `${formatMinSec(s.start_sec)}–${formatMinSec(s.end_sec)}`).join(", ")}
        {order.price_rub != null ? ` · ${formatRub(order.price_rub)}` : ""}
      </p>
      {order.status === "awaiting_payment" ? (
        <p className="mt-2 text-[13px] text-omf-ink">Оплата и детали — в личном чате с менеджером.</p>
      ) : null}
      {order.status === "in_progress" ? (
        <p className="mt-2 text-[13px] text-omf-ink">Оплата получена, делаем ролики. Пришлём их в бот.</p>
      ) : null}
      {order.status === "ready" ? <ReadyVideos order={order} /> : null}
    </article>
  );
}

function PromoPageInner() {
  const viewParam = useSearchParams().get("view");
  const [view, setView] = useState<View>("service");
  // Вид из адреса — после гидратации и при переходе по ссылке «Мои заказы» с этой же страницы.
  useEffect(() => {
    setView(viewParam === "orders" ? "orders" : "service");
  }, [viewParam]);
  const catalog = useSWR("promo-catalog", fetchPromoCatalog, SWR_LIST_OPTIONS);
  const mine = useSWR("promo-orders", fetchMyPromoOrders, SWR_LIST_OPTIONS);

  const settings = catalog.data?.settings;
  const examples = catalog.data?.examples ?? [];
  const orders = mine.data?.orders ?? [];
  const draft = mine.data?.draft ?? null;

  const switchView = (v: View) => {
    hapticMap.impactLight();
    setView(v);
    const url = new URL(window.location.href);
    if (v === "orders") url.searchParams.set("view", "orders");
    else url.searchParams.delete("view");
    window.history.replaceState(null, "", url.toString());
  };

  return (
    <div className="mx-auto min-h-app w-full max-w-lg px-1 pb-40 pt-6 text-omf-ink">
      <PullRefreshBrand />
      <ScreenHeader
        title="Промо-сторис"
        intro="Вертикальные ролики 15–20 секунд к вашему треку для сторис и Reels. Делаем вручную в двух фирменных стилях."
      />

      <div role="tablist" className="mb-5 grid grid-cols-2 gap-1 rounded-control border border-omf-line bg-omf-surface p-1">
        {(
          [
            ["service", "Услуга"],
            ["orders", orders.length ? `Мои заказы · ${orders.length}` : "Мои заказы"]
          ] as const
        ).map(([v, label]) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={view === v}
            onClick={() => switchView(v)}
            className={cn(
              "omf-focus min-h-[40px] rounded-[10px] text-[14px] font-medium transition-colors",
              view === v ? "bg-omf-bg text-omf-ink" : "text-omf-graphite"
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {view === "service" ? (
        <section className="flex flex-col gap-5">
          {catalog.error ? <p className="text-[14px] text-omf-red">Не удалось загрузить витрину.</p> : null}

          {examples.length ? (
            <div className="-mx-1 flex snap-x gap-2.5 overflow-x-auto px-1 pb-1" aria-label="Примеры роликов">
              {examples.map((ex) => (
                <ExampleVideo key={ex.id} ex={ex} />
              ))}
            </div>
          ) : catalog.isLoading ? (
            <div className="flex gap-2.5">
              <div className="aspect-[9/16] w-[42%] animate-pulse rounded-control bg-omf-surface" />
              <div className="aspect-[9/16] w-[42%] animate-pulse rounded-control bg-omf-surface" />
            </div>
          ) : null}

          <ul className="flex flex-col gap-2 text-[14px] leading-relaxed text-omf-graphite">
            <li>
              <span className="text-omf-ink">Что нужно от вас:</span> обложка, трек и 1–3 отрезка по 10–30 секунд.
            </li>
            <li>
              <span className="text-omf-ink">Что получите:</span> MP4 1080×1920, полная версия и лёгкая для быстрой
              загрузки в соцсети.
            </li>
            <li>
              <span className="text-omf-ink">Оплата:</span> лично в чате с менеджером, после оформления заказа.
            </li>
          </ul>

          {settings ? (
            settings.is_enabled ? (
              <div className="flex flex-col gap-2">
                {settings.price_rub > 0 ? (
                  <p className="text-[15px] font-semibold text-omf-ink">{priceLine(settings.price_rub, settings.price_mode)}</p>
                ) : null}
                <Link href="/promo/new" className="omf-btn-primary w-full" onClick={() => hapticMap.impactLight()}>
                  {draft ? "Продолжить заказ" : "Заказать"}
                </Link>
              </div>
            ) : (
              <p className="rounded-control border border-omf-line bg-omf-surface px-4 py-3 text-[14px] text-omf-graphite">
                Приём заказов скоро откроется.
              </p>
            )
          ) : null}
        </section>
      ) : (
        <section className="flex flex-col gap-2">
          {mine.error ? <p className="text-[14px] text-omf-red">Не удалось загрузить заказы.</p> : null}
          {draft ? (
            <Link
              href="/promo/new"
              className="omf-focus rounded-control border border-dashed border-omf-line-strong px-4 py-3 text-[14px] text-omf-ink"
            >
              Незаконченный заказ — продолжить заполнение →
            </Link>
          ) : null}
          {mine.isLoading ? (
            <div className="h-24 animate-pulse rounded-control bg-omf-surface" />
          ) : mine.error ? null : orders.length === 0 && !draft ? (
            <EmptyShelf
              sticker="промо"
              title="Заказов пока нет"
              text="Оформите заказ — он появится здесь со статусом, а готовые ролики можно будет скачать."
              action={
                <button type="button" className="omf-btn-secondary w-full" onClick={() => switchView("service")}>
                  К услуге
                </button>
              }
            />
          ) : (
            orders.map((o) => <OrderCard key={o.id} order={o} />)
          )}
        </section>
      )}
    </div>
  );
}

export default function PromoPage() {
  return (
    <AuthGuard>
      <Suspense fallback={<div className="min-h-app" />}>
        <PromoPageInner />
      </Suspense>
    </AuthGuard>
  );
}
