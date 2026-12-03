"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Archive, ChevronLeft, Copy, Download, Loader2, MessageCircle } from "lucide-react";
import { toast } from "sonner";
import useSWR, { mutate as mutateSWR } from "swr";
import { adminDownloadToDisk } from "@/features/admin/download";
import { fetchAdminPromoOrder, setAdminPromoStatus } from "@/features/promo/admin-api";
import { MOOD_INFO, STATUS_CHIP, STYLE_INFO, formatRub } from "@/features/promo/labels";
import { useAdminGate } from "@/features/promo/useAdminGate";
import { hapticMap } from "@/lib/haptic-map";
import { openTelegramChat } from "@/lib/open-smart-link";
import { PROMO_STATUS_LABEL, formatMinSec, promoNextStatus } from "@/lib/promo/order";
import { getTelegramWebApp } from "@/lib/telegram";
import { cn } from "@/lib/utils";

function formatBytes(n: number | null | undefined): string {
  if (!n) return "";
  return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} МБ` : `${Math.round(n / 1024)} КБ`;
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

/** Файл из Blob с заголовком «скачать»; в Telegram открываем во внешнем браузере. */
function openFileDownload(url: string) {
  const u = new URL(url);
  u.searchParams.set("download", "1");
  const webApp = getTelegramWebApp();
  if (webApp?.openLink) webApp.openLink(u.toString());
  else window.open(u.toString(), "_blank", "noopener,noreferrer");
}

export default function AdminPromoOrderPage() {
  const { isAdmin, resolved } = useAdminGate();
  const id = Number(useParams<{ orderId: string }>().orderId);
  const { data, error, isLoading, mutate } = useSWR(isAdmin && id > 0 ? (["admin-promo-order", id] as const) : null, () =>
    fetchAdminPromoOrder(id)
  );
  const [busy, setBusy] = useState<string | null>(null);

  if (resolved && !isAdmin) return null;

  async function act(action: "paid" | "cancel") {
    if (action === "cancel" && !window.confirm(`Отменить заказ #${id}? Клиенту придёт сообщение от бота.`)) return;
    setBusy(action);
    try {
      const r = await setAdminPromoStatus(id, action);
      hapticMap.notificationSuccess();
      toast.success(
        action === "paid"
          ? r.notified
            ? "Оплата отмечена, клиенту отправлено сообщение"
            : "Оплата отмечена. Клиенту написать не удалось (нет Telegram)."
          : "Заказ отменён"
      );
      await mutate();
      void mutateSWR((key) => Array.isArray(key) && key[0] === "admin-promo-orders");
    } catch (e) {
      hapticMap.notificationError();
      toast.error(e instanceof Error ? e.message : "Не получилось");
    } finally {
      setBusy(null);
    }
  }

  async function downloadZip() {
    setBusy("zip");
    try {
      await adminDownloadToDisk(`/api/admin/promo/orders/${id}/bundle`, `promo-${id}.zip`);
      hapticMap.notificationSuccess();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Не удалось скачать архив");
    } finally {
      setBusy(null);
    }
  }

  const o = data?.order;
  const snippets = data?.snippets ?? [];
  const results = data?.results ?? [];

  return (
    <div className="mx-auto min-h-app max-w-lg px-1 pb-40 pt-4 text-omf-ink lg:max-w-3xl">
      <Link href="/admin/promo" className="omf-focus -ml-1 mb-4 inline-flex items-center gap-1 text-[15px] text-omf-graphite">
        <ChevronLeft className="h-5 w-5" aria-hidden /> Заказы промо
      </Link>

      {error ? <p className="text-[14px] text-omf-red">{error instanceof Error ? error.message : "Ошибка загрузки."}</p> : null}
      {isLoading || !o ? (
        !error ? <div className="h-72 animate-pulse rounded-control bg-omf-surface" /> : null
      ) : (
        <>
          <header className="mb-5 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[13px] text-omf-graphite">Заказ промо #{o.id}</p>
              <h1 className="mt-1 break-words text-[26px] font-bold leading-tight tracking-[-0.03em]">
                {o.artist} — {o.title}
              </h1>
            </div>
            <span className={cn("mt-1 shrink-0 rounded-full border px-2.5 py-1 text-[12px]", STATUS_CHIP[o.status])}>
              {PROMO_STATUS_LABEL[o.status]}
            </span>
          </header>

          <div className="grid gap-4 sm:grid-cols-[200px_1fr]">
            {o.cover_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={o.cover_url} alt="Обложка" className="aspect-square w-full rounded-control object-cover sm:w-[200px]" />
            ) : null}
            <div className="flex min-w-0 flex-col gap-3">
              {o.track_url ? <audio src={o.track_url} controls preload="none" className="w-full" /> : null}
              <dl className="divide-y divide-omf-line rounded-control border border-omf-line bg-omf-surface text-[14px]">
                {(
                  [
                    ["Стиль", o.style ? STYLE_INFO[o.style].title : "—"],
                    ["Настроение", o.mood ? MOOD_INFO[o.mood].title : "—"],
                    ["Подпись", data.orderJson.tag || "Без подписи"],
                    ["Порядок", o.artist_below ? "Название, ник под ним" : "Ник над названием"],
                    [
                      "Отрезки",
                      snippets.map((s) => `${formatMinSec(s.start_sec)}–${formatMinSec(s.end_sec)}`).join(", ")
                    ],
                    ["Комментарий", o.comment?.trim() || "—"],
                    ["Сумма", o.price_rub != null ? formatRub(o.price_rub) : "—"],
                    ["Оформлен", formatDateTime(o.submitted_at)]
                  ] as const
                ).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-4 px-4 py-2.5">
                    <dt className="shrink-0 text-omf-graphite">{k}</dt>
                    <dd className="min-w-0 whitespace-pre-wrap break-words text-right">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>

          <section className="mt-5 flex flex-col gap-2">
            <h2 className="text-[15px] font-semibold">Клиент</h2>
            <div className="flex items-center justify-between gap-3 rounded-control border border-omf-line bg-omf-surface px-4 py-3 text-[14px]">
              <span className="min-w-0 truncate">
                {o.telegram_username ? `@${o.telegram_username}` : o.telegram_id ? `Telegram id ${o.telegram_id}` : "Веб-аккаунт без Telegram"}
              </span>
              {o.telegram_username ? (
                <button
                  type="button"
                  className="omf-focus flex shrink-0 items-center gap-1.5 text-omf-ultra-text"
                  onClick={() => openTelegramChat(o.telegram_username as string)}
                >
                  <MessageCircle className="h-4 w-4" aria-hidden /> Написать
                </button>
              ) : null}
            </div>
          </section>

          <section className="mt-5 flex flex-col gap-2">
            <h2 className="text-[15px] font-semibold">Материалы</h2>
            <button type="button" className="omf-btn-secondary w-full gap-2" disabled={busy !== null} onClick={() => void downloadZip()}>
              {busy === "zip" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Archive className="h-4 w-4" />}
              Скачать заказ одним архивом
            </button>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ["Обложка", o.cover_url, o.cover_bytes],
                  ["Трек", o.track_url, o.track_bytes]
                ] as const
              ).map(([label, url, bytes]) => (
                <button
                  key={label}
                  type="button"
                  disabled={!url}
                  onClick={() => url && openFileDownload(url)}
                  className="omf-focus flex min-h-[52px] items-center gap-2 rounded-control border border-omf-line px-3 text-left text-[14px] disabled:opacity-40"
                >
                  <Download className="h-4 w-4 shrink-0 text-omf-graphite" aria-hidden />
                  <span className="min-w-0">
                    <span className="block">{label}</span>
                    <span className="block truncate text-[12px] text-omf-graphite">{formatBytes(Number(bytes))}</span>
                  </span>
                </button>
              ))}
            </div>
            <details className="group rounded-control border border-omf-line">
              <summary className="omf-focus flex cursor-pointer list-none items-center justify-between px-4 py-3 text-[14px] text-omf-graphite [&::-webkit-details-marker]:hidden">
                order.json
                <span className="transition-transform group-open:rotate-90" aria-hidden>
                  ›
                </span>
              </summary>
              <div className="relative border-t border-omf-line">
                <button
                  type="button"
                  aria-label="Скопировать order.json"
                  className="omf-focus absolute right-2 top-2 rounded-[8px] bg-omf-surface p-1.5 text-omf-graphite"
                  onClick={() => {
                    void navigator.clipboard?.writeText(JSON.stringify(data.orderJson, null, 2));
                    toast.success("Скопировано");
                  }}
                >
                  <Copy className="h-4 w-4" />
                </button>
                <pre className="overflow-x-auto p-4 text-[12px] leading-relaxed text-omf-ink">
                  {JSON.stringify(data.orderJson, null, 2)}
                </pre>
              </div>
            </details>
          </section>

          {results.length ? (
            <section className="mt-5 flex flex-col gap-2">
              <h2 className="text-[15px] font-semibold">Готовые ролики</h2>
              <ul className="divide-y divide-omf-line rounded-control border border-omf-line text-[14px]">
                {results.map((r) => (
                  <li key={`${r.snippet_idx}-${r.variant}`} className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <span>
                      Отрезок {r.snippet_idx + 1} · {r.variant === "full" ? "полная" : "лёгкая"}
                    </span>
                    <span className="text-omf-graphite">{formatBytes(r.bytes)}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section className="mt-6 flex flex-col gap-2">
            {promoNextStatus(o.status, "paid") ? (
              <button type="button" className="omf-btn-primary w-full" disabled={busy !== null} onClick={() => void act("paid")}>
                {busy === "paid" ? "Отмечаем…" : "Оплачено"}
              </button>
            ) : null}
            {promoNextStatus(o.status, "cancel") ? (
              <button
                type="button"
                className="omf-btn-secondary w-full text-omf-red"
                disabled={busy !== null}
                onClick={() => void act("cancel")}
              >
                {busy === "cancel" ? "Отменяем…" : "Отменить заказ"}
              </button>
            ) : null}
            {o.status === "in_progress" ? (
              <p className="text-center text-[13px] text-omf-graphite">Загрузка готовых роликов появится на следующем этапе.</p>
            ) : null}
          </section>
        </>
      )}
    </div>
  );
}
