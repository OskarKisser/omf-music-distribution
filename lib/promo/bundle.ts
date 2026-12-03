import type { PromoOrderRow } from "@/lib/promo/order";

/** Имя архива: номер заказа и артист — латиницей и цифрами, остальное заменяем. */
export function promoBundleFilename(order: Pick<PromoOrderRow, "id" | "artist" | "title">): string {
  const part = (s: string | null) =>
    (s ?? "")
      .normalize("NFKD")
      .replace(/[^\w\s-]/g, "")
      .trim()
      .replace(/\s+/g, "-")
      .slice(0, 40);
  const tail = [part(order.artist), part(order.title)].filter(Boolean).join("_");
  return `promo-${order.id}${tail ? `_${tail}` : ""}.zip`;
}
