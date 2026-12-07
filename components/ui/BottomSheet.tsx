"use client";

import { useEffect, useId, type ReactNode } from "react";
import { Drawer } from "vaul";
import { X } from "lucide-react";
import { getTelegramWebApp } from "@/lib/telegram";
import { hapticMap } from "@/lib/haptic-map";

type BottomSheetProps = {
  open: boolean;
  onClose: () => void;
  /** Шапка листа: слева то, что передали (обложка + название или заголовок), справа крестик. */
  header: (titleId: string) => ReactNode;
  children: ReactNode;
};

/**
 * Лист снизу (vaul): выезжает пружиной, закрывается свайпом за ручку, фоном, крестиком и Esc.
 * Тянуть можно только за ручку (`handleOnly`): иначе жест конфликтует с прокруткой и колёсами
 * выбора даты внутри листа. Пока лист открыт, вертикальный свайп Telegram выключен —
 * без этого тот же жест сворачивал бы мини-приложение целиком.
 */
export function BottomSheet({ open, onClose, header, children }: BottomSheetProps) {
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    hapticMap.impactLight();
    const webApp = getTelegramWebApp();
    const canToggle = webApp?.isVersionAtLeast?.("7.7") ?? false;
    if (canToggle) webApp?.disableVerticalSwipes?.();
    return () => {
      if (canToggle) webApp?.enableVerticalSwipes?.();
    };
  }, [open]);

  return (
    <Drawer.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      handleOnly
    >
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-[100] bg-black/55 backdrop-blur-[2px]" />
        <Drawer.Content
          aria-describedby={undefined}
          className="omf-sheet fixed inset-x-0 bottom-0 z-[101] mx-auto flex max-h-[88dvh] w-full max-w-lg flex-col rounded-t-[28px] outline-none"
        >
          <Drawer.Handle className="!mb-1.5 !mt-2.5 !h-1.5 !w-10 !rounded-full !bg-[var(--omf-line-strong)] !opacity-100" />
          <div
            className="overflow-y-auto px-5 pt-1"
            style={{ paddingBottom: "calc(1.75rem + env(safe-area-inset-bottom, 0px) + var(--keyboard-overlap, 0px))" }}
          >
            <div className="flex items-center gap-3">
              <Drawer.Title asChild>
                <div className="min-w-0 flex-1">{header(titleId)}</div>
              </Drawer.Title>
              <button
                type="button"
                onClick={onClose}
                aria-label="Закрыть"
                className="omf-focus flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-omf-surface-2 text-omf-graphite transition-colors hover:text-omf-ink"
              >
                <X className="h-[18px] w-[18px]" aria-hidden />
              </button>
            </div>
            <div className="mt-4">{children}</div>
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
