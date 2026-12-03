import { getExpectedAdminTelegramId } from "@/lib/admin";
import { escapeHtml, sendTelegramBotMessage } from "@/lib/telegram-bot.server";
import {
  formatMinSec,
  promoTagText,
  type PromoOrderRow,
  type PromoSnippetRow
} from "@/lib/promo/order";

const STYLE_LABEL = { story: "Story", card: "Card" } as const;
const MOOD_LABEL = { energetic: "Энергичный", lyrical: "Лиричный" } as const;

function adminChatId(): string | null {
  try {
    const id = String(getExpectedAdminTelegramId());
    return /^\d+$/.test(id) && id !== "0" ? id : null;
  } catch {
    return null;
  }
}

function formatRub(n: number): string {
  return `${n.toLocaleString("ru-RU")} ₽`;
}

/** Текст админу о новом заказе: все параметры и кто заказал. */
export function buildNewPromoOrderText(
  order: PromoOrderRow & { price_rub?: number | null },
  snippets: PromoSnippetRow[]
): string {
  const who = order.telegram_username
    ? `@${escapeHtml(order.telegram_username)}`
    : order.telegram_id
      ? `<a href="tg://user?id=${order.telegram_id}">id ${order.telegram_id}</a>`
      : "веб-аккаунт без Telegram";
  const tag = promoTagText(order.tag_kind, order.tag_date) || "без подписи";
  const lines = [
    `🎬 <b>Новый заказ промо #${order.id}</b>`,
    "",
    `${escapeHtml(order.artist ?? "")} — ${escapeHtml(order.title ?? "")}`,
    `Стиль: ${order.style ? STYLE_LABEL[order.style] : "?"}, ${order.mood ? MOOD_LABEL[order.mood] : "?"}`,
    `Подпись: ${escapeHtml(tag)}, ${order.artist_below ? "название, ник под ним" : "ник над названием"}`,
    `Отрезки: ${[...snippets]
      .sort((a, b) => a.idx - b.idx)
      .map((s) => `${formatMinSec(s.start_sec)}–${formatMinSec(s.end_sec)}`)
      .join(", ")}`
  ];
  if (order.comment?.trim()) lines.push(`Комментарий: ${escapeHtml(order.comment)}`);
  if (order.price_rub != null) lines.push(`Сумма: ${formatRub(order.price_rub)}`);
  lines.push("", `Клиент: ${who}`, "Статус: ожидает оплаты. Клиент напишет вам в личку.");
  return lines.join("\n");
}

/** Сообщение админу о новом заказе. Ошибки не пробрасываются: заказ уже оформлен. */
export async function notifyAdminNewPromoOrder(
  order: PromoOrderRow & { price_rub?: number | null },
  snippets: PromoSnippetRow[]
): Promise<boolean> {
  const chatId = adminChatId();
  if (!chatId) return false;
  try {
    const sent = await sendTelegramBotMessage({ chatId, text: buildNewPromoOrderText(order, snippets) });
    if (!sent.ok) console.error("[promo] notify admin:", sent.error);
    return sent.ok;
  } catch (e) {
    console.error("[promo] notify admin:", e instanceof Error ? e.message : e);
    return false;
  }
}
