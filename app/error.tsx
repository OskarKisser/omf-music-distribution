"use client";

import { useEffect } from "react";
import { ErrorState } from "@/components/ui/ErrorState";

export default function AppError({
  error,
  reset
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[app/error] route error boundary triggered", error);
  }, [error]);

  return (
    <div className="mx-auto flex min-h-[60vh] w-full max-w-md flex-col justify-center px-4 py-8">
      <ErrorState
        title="Экран не загрузился"
        text="Не получилось получить данные. Проверь интернет и попробуй ещё раз."
        onRetry={() => reset()}
        retryLabel="Попробовать ещё раз"
      />
    </div>
  );
}
