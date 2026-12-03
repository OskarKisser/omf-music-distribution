"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronLeft, Eye, EyeOff, Trash2 } from "lucide-react";
import { toast } from "sonner";
import useSWR from "swr";
import { WizardToggleRow } from "@/features/release/createRelease/components/WizardToggleRow";
import {
  deleteAdminPromoExample,
  fetchAdminPromoExamples,
  fetchAdminPromoSettings,
  patchAdminPromoExample,
  saveAdminPromoSettings,
  uploadAdminPromoExample,
  type AdminPromoExample
} from "@/features/promo/admin-api";
import { OptionCard } from "@/features/promo/components/OptionCard";
import { MOOD_INFO, STYLE_INFO, priceLine } from "@/features/promo/labels";
import { useAdminGate } from "@/features/promo/useAdminGate";
import { WIZARD_FIELD_LABEL_CLASS, WIZARD_INPUT_CLASS } from "@/lib/glass-form-classes";
import { hapticMap } from "@/lib/haptic-map";
import type { PromoMood, PromoStyle } from "@/lib/promo/order";
import { cn } from "@/lib/utils";

function ExampleRow({
  ex,
  onChanged,
  onDeleted
}: {
  ex: AdminPromoExample;
  onChanged: (ex: AdminPromoExample) => void;
  onDeleted: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Не получилось");
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className={cn("flex gap-3 py-3", !ex.is_active && "opacity-50")}>
      <video src={ex.video_url} className="aspect-[9/16] w-20 shrink-0 rounded-[10px] bg-omf-surface object-cover" muted playsInline preload="metadata" />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap gap-1.5">
          {(["story", "card"] as const).map((st) => (
            <button
              key={st}
              type="button"
              disabled={busy}
              onClick={() => void run(async () => onChanged(await patchAdminPromoExample(ex.id, { style: st })))}
              className={cn(
                "rounded-full border px-2.5 py-1 text-[12.5px]",
                ex.style === st ? "border-omf-ultra text-omf-ink" : "border-omf-line text-omf-graphite"
              )}
            >
              {STYLE_INFO[st].title}
            </button>
          ))}
          {(["energetic", "lyrical"] as const).map((md) => (
            <button
              key={md}
              type="button"
              disabled={busy}
              onClick={() => void run(async () => onChanged(await patchAdminPromoExample(ex.id, { mood: md })))}
              className={cn(
                "rounded-full border px-2.5 py-1 text-[12.5px]",
                ex.mood === md ? "border-omf-ultra text-omf-ink" : "border-omf-line text-omf-graphite"
              )}
            >
              {MOOD_INFO[md].title}
            </button>
          ))}
        </div>
        <div className="flex gap-3 text-[13px] text-omf-graphite">
          <button
            type="button"
            disabled={busy}
            className="omf-focus flex items-center gap-1"
            onClick={() => void run(async () => onChanged(await patchAdminPromoExample(ex.id, { is_active: !ex.is_active })))}
          >
            {ex.is_active ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
            {ex.is_active ? "Скрыть" : "Показать"}
          </button>
          <button
            type="button"
            disabled={busy}
            className="omf-focus flex items-center gap-1 text-omf-red"
            onClick={() => {
              if (!window.confirm("Удалить пример? Видео удалится из хранилища.")) return;
              void run(async () => {
                await deleteAdminPromoExample(ex.id);
                onDeleted();
              });
            }}
          >
            <Trash2 className="h-4 w-4" aria-hidden /> Удалить
          </button>
        </div>
      </div>
    </li>
  );
}

export default function AdminPromoSettingsPage() {
  const { isAdmin, resolved } = useAdminGate();
  const settings = useSWR(isAdmin ? "admin-promo-settings" : null, fetchAdminPromoSettings);
  const examples = useSWR(isAdmin ? "admin-promo-examples" : null, fetchAdminPromoExamples);

  const [price, setPrice] = useState("");
  const [mode, setMode] = useState<"per_video" | "per_order">("per_video");
  const [manager, setManager] = useState("");
  const [saving, setSaving] = useState(false);

  const [newStyle, setNewStyle] = useState<PromoStyle>("story");
  const [newMood, setNewMood] = useState<PromoMood>("lyrical");
  const [uploadPct, setUploadPct] = useState<number | null>(null);

  // Форму заполняем с сервера один раз: повторная загрузка (возврат в окно) не затирает ввод.
  const filled = useRef(false);
  useEffect(() => {
    const s = settings.data;
    if (!s || filled.current) return;
    filled.current = true;
    setPrice(s.price_rub ? String(s.price_rub) : "");
    setMode(s.price_mode);
    setManager(s.manager_username ?? "");
  }, [settings.data]);

  if (resolved && !isAdmin) return null;

  const s = settings.data;
  const priceNum = Number(price.replace(/\s/g, "")) || 0;
  const canEnable = priceNum > 0 && manager.trim().length > 0;

  async function save(patch: Parameters<typeof saveAdminPromoSettings>[0], okText: string) {
    setSaving(true);
    try {
      await settings.mutate(await saveAdminPromoSettings(patch), { revalidate: false });
      hapticMap.notificationSuccess();
      toast.success(okText);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Не удалось сохранить");
    } finally {
      setSaving(false);
    }
  }

  async function onVideo(file: File) {
    setUploadPct(0);
    try {
      const ex = await uploadAdminPromoExample(file, newStyle, newMood, setUploadPct);
      await examples.mutate((list) => [...(list ?? []), ex], { revalidate: false });
      toast.success("Пример добавлен");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Не удалось загрузить видео");
    } finally {
      setUploadPct(null);
    }
  }

  return (
    <div className="mx-auto min-h-app max-w-lg px-1 pb-40 pt-4 text-omf-ink">
      <Link href="/admin/promo" className="omf-focus -ml-1 mb-4 inline-flex items-center gap-1 text-[15px] text-omf-graphite">
        <ChevronLeft className="h-5 w-5" aria-hidden /> Заказы промо
      </Link>
      <h1 className="mb-6 text-[28px] font-bold tracking-[-0.03em]">Цена и примеры</h1>

      {settings.error ? <p className="mb-4 text-[14px] text-omf-red">Не удалось загрузить настройки.</p> : null}

      <section className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5">
          <span className={WIZARD_FIELD_LABEL_CLASS}>Цена, ₽</span>
          <input
            className={WIZARD_INPUT_CLASS}
            inputMode="numeric"
            value={price}
            placeholder="1500"
            onChange={(e) => setPrice(e.target.value.replace(/[^\d]/g, ""))}
          />
        </label>
        <div role="radiogroup" className="grid grid-cols-2 gap-2">
          <OptionCard compact selected={mode === "per_video"} onSelect={() => setMode("per_video")} title="За ролик" />
          <OptionCard compact selected={mode === "per_order"} onSelect={() => setMode("per_order")} title="За заказ" />
        </div>
        <label className="flex flex-col gap-1.5">
          <span className={WIZARD_FIELD_LABEL_CLASS}>Менеджер для оплаты (username в Telegram)</span>
          <input
            className={WIZARD_INPUT_CLASS}
            value={manager}
            placeholder="@username"
            autoCapitalize="off"
            autoCorrect="off"
            onChange={(e) => setManager(e.target.value)}
          />
        </label>
        <button
          type="button"
          className="omf-btn-secondary w-full"
          disabled={saving || !s}
          onClick={() => {
            if (!canEnable) {
              toast.error("Укажите цену и username менеджера");
              return;
            }
            void save({ price_rub: priceNum, price_mode: mode, manager_username: manager }, "Сохранено");
          }}
        >
          Сохранить
        </button>
        {priceNum > 0 ? <p className="-mt-2 text-[13px] text-omf-graphite">Клиенты увидят: {priceLine(priceNum, mode)}</p> : null}

        {s ? (
          <WizardToggleRow
            id="promo-enabled"
            label="Принимать заказы"
            hint={
              s.is_enabled
                ? "Вкладка «Промо» открыта для заказов"
                : canEnable
                  ? "Сейчас клиенты видят «Приём заказов скоро откроется»"
                  : "Сначала укажите цену и менеджера"
            }
            checked={s.is_enabled}
            onChange={(next) => {
              if (!next) {
                void save({ is_enabled: false }, "Приём заказов закрыт");
                return;
              }
              if (!canEnable) {
                toast.error("Сначала укажите цену и username менеджера");
                return;
              }
              // Включение сохраняет и то, что введено в форме.
              void save(
                { price_rub: priceNum, price_mode: mode, manager_username: manager, is_enabled: true },
                "Приём заказов открыт"
              );
            }}
          />
        ) : null}
      </section>

      <section className="mt-10">
        <h2 className="text-[20px] font-bold tracking-[-0.02em]">Галерея примеров</h2>
        <p className="mt-1 text-[13.5px] text-omf-graphite">
          MP4 до 160 МБ. Стиль и настроение нужны, чтобы показать пример у нужной кнопки в форме.
        </p>

        <div className="mt-4 flex flex-col gap-2 rounded-control border border-omf-line p-3">
          <div className="grid grid-cols-2 gap-2">
            {(["story", "card"] as const).map((st) => (
              <OptionCard key={st} compact selected={newStyle === st} onSelect={() => setNewStyle(st)} title={STYLE_INFO[st].title} />
            ))}
            {(["energetic", "lyrical"] as const).map((md) => (
              <OptionCard key={md} compact selected={newMood === md} onSelect={() => setNewMood(md)} title={MOOD_INFO[md].title} />
            ))}
          </div>
          <label className="omf-btn-primary w-full cursor-pointer">
            <input
              type="file"
              accept="video/mp4,.mp4"
              className="sr-only"
              disabled={uploadPct != null}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void onVideo(f);
              }}
            />
            {uploadPct != null ? `Загружаем… ${uploadPct}%` : "Загрузить видео"}
          </label>
        </div>

        {examples.error ? <p className="mt-3 text-[14px] text-omf-red">Не удалось загрузить примеры.</p> : null}
        <ul className="mt-2 divide-y divide-omf-line">
          {(examples.data ?? []).map((ex) => (
            <ExampleRow
              key={ex.id}
              ex={ex}
              onChanged={(next) => void examples.mutate((list) => (list ?? []).map((x) => (x.id === next.id ? next : x)), { revalidate: false })}
              onDeleted={() => void examples.mutate((list) => (list ?? []).filter((x) => x.id !== ex.id), { revalidate: false })}
            />
          ))}
        </ul>
        {examples.data && examples.data.length === 0 ? (
          <p className="py-6 text-center text-[14px] text-omf-graphite">Примеров пока нет.</p>
        ) : null}
      </section>
    </div>
  );
}
