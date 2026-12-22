"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  useIsTelegramMiniApp,
  checkIsTelegramMiniApp
} from "@/lib/hooks/useIsTelegramMiniApp";
import { appendCurrentTelegramHash } from "@/lib/telegram";
import { takeTelegramStartPath } from "@/lib/start-path";
import { LoadingScreen } from "@/components/LoadingScreen";

/**
 * Root page - smart redirect based on authentication
 * - Authenticated users → /library (main dashboard)
 * - Unauthenticated users → /login
 */
export default function HomePage() {
  const router = useRouter();
  const isTelegram = useIsTelegramMiniApp();
  const [webAuthState, setWebAuthState] = useState<"loading" | "authed" | "guest">("loading");

  useEffect(() => {
    // Telegram: клиентский переход без перезагрузки документа — скрипты и SDK Telegram уже в памяти,
    // `#tgWebAppData` переносим в адрес. Полная перезагрузка на холодном старте стоила лишнюю загрузку бандла.
    if ((typeof window !== "undefined" && checkIsTelegramMiniApp()) || isTelegram) {
      router.replace(appendCurrentTelegramHash(takeTelegramStartPath() ?? "/library"));
      return;
    }
    let active = true;

    // Web-only fallback: resolve auth lazily to keep Telegram entry faster.
    void (async () => {
      const { createSupabaseBrowser } = await import("@/lib/supabase");
      const supabase = createSupabaseBrowser();
      const {
        data: { session }
      } = await supabase.auth.getSession();
      if (!active) return;
      setWebAuthState(session?.user ? "authed" : "guest");
    })();

    return () => {
      active = false;
    };
  }, [isTelegram, router]);

  useEffect(() => {
    if (webAuthState === "loading") return;
    if (webAuthState === "authed") {
      router.replace(appendCurrentTelegramHash("/library"));
      return;
    }
    router.replace(appendCurrentTelegramHash("/login"));
  }, [webAuthState, router]);

  return <LoadingScreen />;
}
