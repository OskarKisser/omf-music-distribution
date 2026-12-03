"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { isAdminUi, isAdminUiByWebSession, peekWebAdminUi } from "@/lib/admin";
import { initTelegramWebApp } from "@/lib/telegram";

/** Пускает на экран только админа (Telegram ADMIN_TELEGRAM_ID или веб-роль admin), остальных уводит на главную. */
export function useAdminGate(): { isAdmin: boolean; resolved: boolean } {
  const router = useRouter();
  const [isAdmin, setIsAdmin] = useState(peekWebAdminUi);
  const [resolved, setResolved] = useState(peekWebAdminUi);

  useEffect(() => {
    initTelegramWebApp();
    setIsAdmin((prev) => prev || isAdminUi());
    void (async () => {
      const web = await isAdminUiByWebSession();
      setIsAdmin((prev) => prev || web);
      setResolved(true);
    })();
  }, []);

  useEffect(() => {
    if (resolved && !isAdmin) router.replace("/");
  }, [resolved, isAdmin, router]);

  return { isAdmin, resolved };
}
