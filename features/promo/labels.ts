import type { PromoMood, PromoStatus, PromoStyle } from "@/lib/promo/order";

export const STYLE_INFO: Record<PromoStyle, { title: string; text: string }> = {
  story: {
    title: "Story",
    text: "Обложка на весь экран, зерно, мягкое движение под бас и кик. Текст поверх обложки."
  },
  card: {
    title: "Card",
    text: "Обложка карточкой на размытом фоне, текст мигает в бит, бейджи VK Музыки, Apple Music, Яндекс Музыки, Spotify и Звука."
  }
};

export const MOOD_INFO: Record<PromoMood, { title: string; text: string }> = {
  energetic: { title: "Энергичный", text: "Чёрно-белый, сильное зерно" },
  lyrical: { title: "Лиричный", text: "Цвета обложки, мягче зерно и движение" }
};

export const STATUS_CHIP: Record<PromoStatus, string> = {
  draft: "border-omf-line text-omf-graphite",
  awaiting_payment: "border-[rgba(255,214,0,0.35)] text-omf-yellow",
  in_progress: "border-[rgba(240,138,108,0.35)] text-omf-ultra-text",
  ready: "border-[rgba(60,200,120,0.4)] text-omf-green",
  cancelled: "border-omf-line text-omf-faint"
};

export function formatRub(n: number): string {
  return `${n.toLocaleString("ru-RU")} ₽`;
}

export function priceLine(price: number, mode: "per_video" | "per_order"): string {
  return mode === "per_video" ? `${formatRub(price)} за ролик` : `${formatRub(price)} за заказ`;
}
