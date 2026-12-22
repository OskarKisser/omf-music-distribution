import type { Instrumentation } from "next";

/** Next вызывает это для каждой необработанной ошибки сервера: страниц, API и server actions. */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  // Импорт именно внутри условия: сборка под edge (middleware) выкидывает ветку вместе с модулями Node.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { reportServerError } = await import("@/lib/server/server-error-report");
    await reportServerError(error, request, context.routePath);
  }
};
