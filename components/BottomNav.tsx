"use client";

import { memo, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import type { LucideIcon } from "lucide-react";
import { Disc3, Shield, Clapperboard, Link2, Megaphone } from "lucide-react";
import { isAdminUi, isAdminUiByWebSession } from "@/lib/admin";
import { hapticMap } from "@/lib/haptic-map";
import { useHideOnScrollDown } from "@/lib/hooks/useHideOnScrollDown";
import { initTelegramWebApp } from "@/lib/telegram";

type NavTab = {
  path: string;
  icon: LucideIcon;
  label: string;
};

function isTabActive(pathname: string, path: string): boolean {
  if (path === "/library") {
    return pathname === "/library" || pathname === "/";
  }
  if (path === "/promo") return pathname === "/promo" || pathname.startsWith("/promo/");
  return pathname === path;
}

const BottomNavInner = memo(function BottomNavInner() {
  const pathname = usePathname();
  const barVisible = useHideOnScrollDown();
  const [showAdminTab, setShowAdminTab] = useState(false);
  
  // Hooks must be called before any conditional returns
  useEffect(() => {
    initTelegramWebApp();
    setShowAdminTab(isAdminUi());
    void (async () => {
      const webAdmin = await isAdminUiByWebSession();
      if (webAdmin) setShowAdminTab(true);
    })();
  }, []);

  const tabs = useMemo<NavTab[]>(
    () => [
      { path: "/library", icon: Disc3, label: "Релизы" },
      { path: "/multi-links", icon: Link2, label: "Ссылки" },
      { path: "/pitching", icon: Megaphone, label: "Питчинг" },
      // «Помощь» — в настройках; её место в меню занял заказ промо-роликов.
      { path: "/promo", icon: Clapperboard, label: "Промо" },
      ...(showAdminTab ? [{ path: "/admin", icon: Shield, label: "Модерация" }] : [])
    ],
    [showAdminTab]
  );

  // Вход и мастер релиза — без меню: в мастере оно перекрывает «Дальше» и уводит посреди заполнения.
  if (pathname === "/login" || pathname?.startsWith("/create") || pathname === "/promo/new") {
    return null;
  }

  return (
    <nav className="pointer-events-none fixed bottom-0 left-0 right-0 z-50" aria-label="Основная навигация">
      <AnimatePresence initial={false}>
        {barVisible ? (
          <motion.div
            key="bottom-nav-bar"
            initial={{ y: 120, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 130, opacity: 0 }}
            transition={{ type: "spring", stiffness: 420, damping: 38 }}
            className={`pointer-events-auto mx-auto max-w-lg ${tabs.length > 4 ? "px-2" : "px-3"}`}
            style={{ paddingBottom: "max(10px, env(safe-area-inset-bottom, 0px))" }}
          >
            {/* Плавающая стеклянная «таблетка»: контент виден сквозь неё, рамки нет — только блик и тень. */}
            <div className={`omf-tabbar flex items-stretch justify-around rounded-[26px] ${tabs.length > 4 ? "p-1" : "p-1.5"}`}>
              {tabs.map((tab) => {
                const isActive = isTabActive(pathname, tab.path);
                const Icon = tab.icon;

                return (
                  <Link
                    key={tab.path}
                    href={tab.path}
                    aria-current={isActive ? "page" : undefined}
                    onClick={() => {
                      if (!isActive) hapticMap.selectionChanged();
                    }}
                    className={`omf-focus group relative flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-[20px] pb-1.5 pt-2 transition-colors duration-200 ${
                      isActive ? "text-omf-ink" : "text-omf-graphite hover:text-omf-ink"
                    }`}
                  >
                    {isActive ? (
                      <motion.span
                        layoutId="activeTab"
                        className="absolute inset-0 rounded-[20px] bg-[var(--omf-surface-2)]"
                        transition={{ type: "spring", stiffness: 500, damping: 40 }}
                        aria-hidden
                      />
                    ) : null}
                    <span className="relative flex h-7 w-7 items-center justify-center transition-transform duration-150 group-active:scale-90">
                      {isActive ? (
                        <motion.span
                          layoutId="activeTabGlow"
                          className="absolute -inset-1 rounded-full opacity-35 blur-md"
                          style={{ background: "var(--omf-accent-gradient)" }}
                          transition={{ type: "spring", stiffness: 500, damping: 40 }}
                          aria-hidden
                        />
                      ) : null}
                      <Icon
                        className={`relative ${isActive ? "text-omf-ink" : ""}`}
                        size={20}
                        strokeWidth={isActive ? 2.3 : 1.8}
                        aria-hidden
                        style={isActive ? { filter: "drop-shadow(0 1px 2px rgba(0,0,0,0.35))" } : undefined}
                      />
                    </span>
                    <span
                      className={`relative max-w-full px-1 leading-tight tracking-[-0.01em] ${
                        // Пять вкладок (с «Модерацией») на 360px: подпись мельче, чтобы влезала в подложку.
                        tabs.length > 4 ? "text-[10px]" : "text-[11px]"
                      } ${isActive ? "font-semibold" : ""}`}
                    >
                      {tab.label}
                    </span>
                  </Link>
                );
              })}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </nav>
  );
});

export const BottomNav = BottomNavInner;
