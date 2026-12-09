"use client";

import { useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { loadSupabaseBrowser } from "@/lib/supabase-lazy";
import { appendCurrentTelegramHash } from "@/lib/telegram";
import { forgetWebAdmin } from "@/lib/admin";
import { forgetReleasesIdentity } from "@/lib/hooks/useReleases";
import { clearReleaseDetailsCache } from "@/lib/release-details-cache";
import type { User } from "@supabase/supabase-js";

/**
 * Последний известный ответ «кто вошёл» на весь сеанс вкладки. Без него каждый экран в вебе
 * начинал с «проверяем…» и показывал экран загрузки при каждом переходе.
 * null — ещё не знаем, undefined — не вошёл, User — вошёл.
 */
let knownUser: User | null | undefined = null;

/** Сбросить при выходе, чтобы следующий экран не взял старого пользователя. */
function forgetWebUser() {
  knownUser = null;
  forgetWebAdmin();
  forgetReleasesIdentity();
  clearReleaseDetailsCache();
}

/**
 * Hook для проверки веб-авторизации
 * Возвращает null пока идет проверка, User если залогинен, undefined если нет
 */
export function useWebAuth(options?: { redirectToLogin?: boolean }) {
  const [user, setUser] = useState<User | null | undefined>(() => knownUser);
  const router = useRouter();
  const pathname = usePathname();
  const { redirectToLogin = false } = options || {};

  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | null = null;

    const apply = (next: User | undefined) => {
      // Сменился или вышел пользователь — кэши прошлого сеанса не показываем.
      if (knownUser && next?.id !== knownUser.id) {
        forgetReleasesIdentity();
        clearReleaseDetailsCache();
      }
      knownUser = next;
      setUser(next);
      if (!next && redirectToLogin && pathname !== "/login") {
        router.replace(appendCurrentTelegramHash("/login"));
      }
    };

    // Сессия читается из локального хранилища: ответ быстрый, но асинхронный — поэтому и кэш выше.
    void loadSupabaseBrowser().then((supabase) => {
      if (cancelled) return;
      supabase.auth.getSession().then(({ data: { session } }) => {
        if (!cancelled) apply(session?.user ?? undefined);
      });
      const {
        data: { subscription }
      } = supabase.auth.onAuthStateChange((_event, session) => {
        if (!cancelled) apply(session?.user ?? undefined);
      });
      unsubscribe = () => subscription.unsubscribe();
    });

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [redirectToLogin, router, pathname]);

  return user;
}

/**
 * Hook для logout
 */
export function useLogout() {
  const router = useRouter();

  const logout = async () => {
    const supabase = await loadSupabaseBrowser();
    await supabase.auth.signOut();
    forgetWebUser();
    router.replace(appendCurrentTelegramHash("/login"));
  };

  return { logout };
}
