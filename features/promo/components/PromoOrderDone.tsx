"use client";

import Link from "next/link";
import { PromoMock } from "@/features/promo/components/PromoParts";
import type { PromoPreview } from "@/features/promo/wizard";
import { hapticMap } from "@/lib/haptic-map";
import { openTelegramChat } from "@/lib/open-smart-link";

type Props = { orderId: number; manager: string | null; preview: PromoPreview };

/** «Заказ оформлен»: осталось написать менеджеру. */
export function PromoOrderDone({ orderId, manager, preview }: Props) {
  return (
    <div className="mx-auto flex min-h-app max-w-lg flex-col items-center px-1 pt-8 text-center text-omf-ink">
      <PromoMock {...preview} className="w-[46%] max-w-[190px] rotate-[-3deg]" />
      <p className="mt-7 text-[13px] text-omf-graphite">Заказ промо #{orderId}</p>
      <h1 className="mt-1 text-[32px] font-bold leading-[0.95] tracking-[-0.05em]">Заказ оформлен</h1>
      <p className="mt-3 max-w-[320px] text-[15px] leading-relaxed text-omf-graphite">
        Осталось оплатить. Напишите менеджеру: сообщение с номером заказа уже готово.
      </p>
      <div className="mt-6 flex w-full flex-col gap-2">
        {manager ? (
          <button
            type="button"
            className="omf-btn-primary w-full"
            onClick={() => {
              hapticMap.impactLight();
              openTelegramChat(manager, `Заказ промо #${orderId}`);
            }}
          >
            Написать менеджеру
          </button>
        ) : (
          <p className="text-[14px] text-omf-graphite">Менеджер напишет вам в Telegram.</p>
        )}
        <Link href="/promo?view=orders" className="omf-btn-secondary w-full">
          Мои заказы
        </Link>
      </div>
    </div>
  );
}
