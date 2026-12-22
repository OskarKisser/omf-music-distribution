import { Fragment, type ReactNode } from "react";

/**
 * Обход бага React в Next 15 (в Next 16 исправлен): если прямой ребёнок тега ещё докачивается во время гидрации,
 * React разбирает тег заново, не вернув курсор на место. Итог — ошибка #418 и полная перерисовка страницы.
 * Фрагмент с `key` ждёт докачку сам, и тег заново не разбирается. Без `key` React его пропускает.
 */
export function HydrationSlot({ children }: { children: ReactNode }) {
  return <Fragment key="slot">{children}</Fragment>;
}
