"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Clapperboard, Download, Film, Music2, Upload } from "lucide-react";
import { motion } from "motion/react";
import useSWR from "swr";
import { AuthGuard } from "@/components/AuthGuard";
import { PullRefreshBrand } from "@/components/PullRefreshBrand";
import { ScreenHeader } from "@/components/ScreenHeader";
import { EmptyShelf } from "@/components/ui/EmptyShelf";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/LibrarySkeleton";
import { BlurFade } from "@/components/magicui/blur-fade";
import { fetchMyPromoOrders, fetchPromoCatalog, type PromoExample, type PromoOrder } from "@/features/promo/api";
import { MOOD_INFO, STATUS_CHIP, STYLE_INFO, formatRub } from "@/features/promo/labels";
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
        className="aspect-[9/16] w-full rounded-[18px] bg-omf-surface object-cover shadow-[var(--omf-shadow-soft)]"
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
                  className="omf-focus glass flex min-h-[48px] items-center gap-2 rounded-control px-3 text-left text-[14px] text-omf-ink transition-transform active:scale-[0.98] disabled:opacity-40"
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
    <article className="omf-card px-4 py-3.5">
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

const PROMO_STEPS = [
  { icon: Upload, t: "Пришли обложку и трек", s: "И 1–3 отрезка по 10–30 секунд" },
  { icon: Film, t: "Соберём ролик", s: "MP4 1080×1920, полная и лёгкая версии" },
  { icon: Music2, t: "Публикуй в сторис и Reels", s: "Оплата в чате с менеджером" }
];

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
        intro="Вертикальные ролики 15–20 секунд к треку для сторис и Reels. Делаем вручную."
      />

      <div role="tablist" className="mb-5 grid grid-cols-2 gap-1 rounded-full bg-omf-surface p-1">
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
              "omf-focus relative min-h-[40px] rounded-full text-[14px] font-semibold transition-colors",
              view === v ? "text-omf-ink" : "text-omf-graphite"
            )}
          >
            {view === v ? (
              <motion.span
                layoutId="promo-view-tab"
                className="absolute inset-0 rounded-full bg-omf-surface-2"
                transition={{ type: "spring", stiffness: 500, damping: 40 }}
              />
            ) : null}
            <span className="relative">{label}</span>
          </button>
        ))}
      </div>

      {view === "service" ? (
        <section className="flex flex-col gap-5">
          {catalog.error ? (
            <ErrorState title="Не удалось загрузить витрину" onRetry={() => void catalog.mutate()} />
          ) : null}

          {examples.length ? (
            <div className="-mx-1 flex snap-x gap-2.5 overflow-x-auto px-1 pb-1" aria-label="Примеры роликов">
              {examples.map((ex) => (
                <ExampleVideo key={ex.id} ex={ex} />
              ))}
            </div>
          ) : catalog.isLoading ? (
            <div className="flex gap-2.5">
              <Skeleton className="aspect-[9/16] w-[42%] rounded-[18px]" />
              <Skeleton className="aspect-[9/16] w-[42%] rounded-[18px]" />
            </div>
          ) : null}

          <ol className="flex flex-col gap-2.5" aria-label="Как это работает">
            {PROMO_STEPS.map(({ icon: Icon, t, s }) => (
              <li key={t} className="flex items-center gap-3 rounded-[16px] bg-omf-surface p-3.5">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[var(--omf-accent-soft)] text-omf-ultra-text">
                  <Icon className="h-5 w-5" aria-hidden />
                </span>
                <span>
                  <span className="block text-[15px] font-semibold">{t}</span>
                  <span className="block text-[13px] text-omf-graphite">{s}</span>
                </span>
              </li>
            ))}
          </ol>

          {settings ? (
            settings.is_enabled ? (
              <div className="flex items-center gap-3">
                {settings.price_rub > 0 ? (
                  <span className="shrink-0">
                    <span className="block whitespace-nowrap text-[26px] font-bold tracking-[-0.03em]">
                      {formatRub(settings.price_rub)}
                    </span>
                    <span className="block text-[13px] text-omf-graphite">
                      {settings.price_mode === "per_order" ? "за заказ" : "за ролик"}
                    </span>
                  </span>
                ) : null}
                <Link href="/promo/new" className="omf-btn-primary min-w-0 flex-1" onClick={() => hapticMap.impactLight()}>
                  {draft ? "Продолжить заказ" : "Заказать ролик"}
                </Link>
              </div>
            ) : (
              <p className="glass-card px-4 py-3 text-[14px] text-omf-graphite">
                Приём заказов скоро откроется.
              </p>
            )
          ) : catalog.isLoading ? (
            <Skeleton className="h-[52px] w-full rounded-full" />
          ) : null}
        </section>
      ) : (
        <section className="flex flex-col gap-2">
          {mine.error ? <ErrorState title="Не удалось загрузить заказы" onRetry={() => void mine.mutate()} /> : null}
          {draft ? (
            <Link
              href="/promo/new"
              className="omf-focus glass-card px-4 py-3 text-[14px] text-omf-ink"
            >
              Незаконченный заказ — продолжить заполнение →
            </Link>
          ) : null}
          {mine.isLoading ? (
            <>
              <Skeleton className="h-24 w-full rounded-[22px]" />
              <Skeleton className="h-24 w-full rounded-[22px]" />
            </>
          ) : mine.error ? null : orders.length === 0 && !draft ? (
            <EmptyShelf
              icon={Clapperboard}
              title="Заказов пока нет"
              text="Оформите заказ — он появится здесь со статусом, а готовые ролики можно будет скачать."
              action={
                <button type="button" className="omf-btn-secondary w-full" onClick={() => switchView("service")}>
                  К услуге
                </button>
              }
            />
          ) : (
            orders.map((o, i) => (
              <BlurFade key={o.id} delay={Math.min(i, 8) * 0.05}>
                <OrderCard order={o} />
              </BlurFade>
            ))
          )}
        </section>
      )}
    </div>
  );
}

export default function PromoPage() {
  return (
    <AuthGuard>
      <Suspense
        fallback={
          <div className="mx-auto flex min-h-app w-full max-w-lg flex-col gap-3 px-1 pt-6">
            <Skeleton className="h-8 w-48 rounded-full" />
            <Skeleton className="h-12 w-full rounded-full" />
            <Skeleton className="h-64 w-full rounded-[22px]" />
          </div>
        }
      >
        <PromoPageInner />
      </Suspense>
    </AuthGuard>
  );
}
