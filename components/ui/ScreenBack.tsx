"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { getTelegramWebApp } from "@/lib/telegram";
import { hapticMap } from "@/lib/haptic-map";
import { cn } from "@/lib/utils";

const POLL_MS = 250;
const POLL_MAX = 40;

type ScreenBackProps = {
  /** Подпись своей кнопки (в вебе): куда вернёмся. */
  label: string;
  onBack: () => void;
  className?: string;
};

/**
 * «Назад» экрана. В Telegram (Bot API 6.1+) — системная кнопка в шапке клиента, своя скрыта:
 * две кнопки с одним действием на экране не нужны. В браузере и в старом клиенте — своя кнопка.
 */
export function ScreenBack({ label, onBack, className }: ScreenBackProps) {
  const [native, setNative] = useState(false);
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    let timer: number | undefined;
    let tries = 0;
    let detach: (() => void) | undefined;

    const attach = () => {
      const webApp = getTelegramWebApp();
      if (!webApp) {
        if (++tries < POLL_MAX) timer = window.setTimeout(attach, POLL_MS);
        return;
      }
      const btn = webApp.BackButton;
      if (!btn || !(webApp.isVersionAtLeast?.("6.1") ?? false)) return;
      const handler = () => {
        hapticMap.impactLight();
        onBackRef.current();
      };
      btn.show();
      btn.onClick(handler);
      setNative(true);
      detach = () => {
        btn.offClick(handler);
        btn.hide();
      };
    };

    attach();
    return () => {
      window.clearTimeout(timer);
      detach?.();
    };
  }, []);

  if (native) return null;

  return (
    <button
      type="button"
      onClick={() => {
        hapticMap.impactLight();
        onBack();
      }}
      className={cn(
        "omf-focus -ml-2 inline-flex items-center gap-1.5 rounded-full px-2 py-1.5 text-[14px] text-omf-graphite transition-colors hover:text-omf-ink",
        className
      )}
    >
      <ArrowLeft className="h-4 w-4" aria-hidden />
      {label}
    </button>
  );
}
