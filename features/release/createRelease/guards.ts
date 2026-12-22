"use client";

import { useEffect, useMemo, useState } from "react";
import type { CreateStep } from "./types";
import { getTelegramUser, initTelegramWebApp } from "@/lib/telegram";
import { useCreateReleaseDraftStore } from "./store";
import { selectIsAssetsComplete, selectIsMetadataComplete, selectIsTracksComplete } from "./completeness";
import { useWebAuth } from "@/lib/hooks/useWebAuth";

type GuardResult =
  | { allowed: true }
  | {
      allowed: false;
      title: string;
      description: string;
      redirectTo: CreateStep;
      actionLabel: string;
    };

export function useStepGuard(step: CreateStep): GuardResult {
  /** После `initTelegramWebApp()` пересчитываем guard (initData / unsafe user могут дозаполниться). */
  const [telegramReadyTick, setTelegramReadyTick] = useState(0);
  useEffect(() => {
    initTelegramWebApp();
    setTelegramReadyTick((n) => n + 1);
  }, []);

  const hasHydrated = useCreateReleaseDraftStore((s) => s.hasHydrated);
  const releaseId = useCreateReleaseDraftStore((s) => s.releaseId);
  const successSummary = useCreateReleaseDraftStore((s) => s.successSummary);
  const submitStatus = useCreateReleaseDraftStore((s) => s.submitStatus);
  const releaseType = useCreateReleaseDraftStore((s) => s.metadata.releaseType);
  const isMetadataComplete = useCreateReleaseDraftStore(selectIsMetadataComplete);
  const isAssetsComplete = useCreateReleaseDraftStore(selectIsAssetsComplete);
  // selectIsTracksComplete already forwards releaseType internally via store selector
  const isTracksComplete = useCreateReleaseDraftStore(selectIsTracksComplete);
  const webUser = useWebAuth({ redirectToLogin: false });

  return useMemo(() => {
    if (!hasHydrated) {
      return {
        allowed: false,
        title: "Загрузка…",
        description: "Подготавливаем черновик релиза.",
        redirectTo: "metadata",
        actionLabel: "Ок"
      };
    }
    if (step === "metadata") return { allowed: true };

    if (
      process.env.NODE_ENV === "production" &&
      (step === "assets" || step === "tracks" || step === "review")
    ) {
      if (webUser === null) {
        return {
          allowed: false,
          title: "Загрузка…",
          description: "Проверяем сессию…",
          redirectTo: "metadata",
          actionLabel: "Ок"
        };
      }
      const hasTelegram = Boolean(getTelegramUser());
      const hasWeb = Boolean(webUser);
      if (!hasTelegram && !hasWeb) {
        return {
          allowed: false,
          title: "Нужна авторизация",
          description:
            "Войдите на сайте или откройте мини-приложение из Telegram. Для веб-входа нужен привязанный Telegram в профиле.",
          redirectTo: "metadata",
          actionLabel: "К паспорту"
        };
      }
    }

    // Экран «Готово» после сабмита: метаданные в сторе могут быть уже очищены, но summary есть.
    if (step === "success" && successSummary) return { allowed: true };

    // После успешной отправки черновик очищается (`clearCreateFormKeepSummaryPreserveSubmit`), но
    // `successSummary` остаётся — иначе на «Проверке» на 1–2 кадра показывалась заглушка про паспорт.
    if (
      step === "review" &&
      (successSummary || submitStatus === "success")
    ) {
      return { allowed: true };
    }

    if (!isMetadataComplete) {
      return {
        allowed: false,
        title: "Сначала заполните паспорт релиза",
        description:
          "Чтобы перейти дальше, нужно заполнить базовые данные релиза на шаге «Паспорт».",
        redirectTo: "metadata",
        actionLabel: "Перейти к паспорту"
      };
    }

    if (step === "assets") return { allowed: true };

    if (
      !releaseId &&
      (step === "tracks" || step === "review" || (step === "success" && !successSummary))
    ) {
      return {
        allowed: false,
        title: "Черновик релиза ещё не создан",
        description: "Загрузите обложку на шаге «Обложка», затем продолжайте.",
        redirectTo: "assets",
        actionLabel: "Перейти к обложке"
      };
    }

    if (!isAssetsComplete) {
      return {
        allowed: false,
        title: "Сначала загрузите обложку",
        description:
          "Перед добавлением треков нужно загрузить обложку (JPG/PNG) на шаге «Обложка».",
        redirectTo: "assets",
        actionLabel: "Перейти к обложке"
      };
    }

    if (step === "tracks") return { allowed: true };

    if (!isTracksComplete) {
      const tracksHint =
        releaseType === "single"
          ? "Сингл должен содержать ровно 1 трек с заполненным названием."
          : "EP/Альбом должен содержать минимум 2 трека с заполненными названиями.";
      return {
        allowed: false,
        title: "Сначала добавьте треки",
        description: tracksHint,
        redirectTo: "tracks",
        actionLabel: "Перейти к трекам"
      };
    }

    if (step === "review") return { allowed: true };

    // success is reachable only after explicit submit, but we allow if successSummary exists
    return { allowed: true };
    // telegramReadyTick намеренно: пересчёт после initTelegramWebApp(), хотя внутри не читается.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    hasHydrated,
    isAssetsComplete,
    isMetadataComplete,
    isTracksComplete,
    releaseId,
    releaseType,
    step,
    submitStatus,
    successSummary,
    telegramReadyTick,
    webUser
  ]);
}
