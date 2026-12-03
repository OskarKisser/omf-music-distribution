import { getExpectedAdminTelegramId } from "@/lib/admin";
import { escapeHtml, sendTelegramBotMessage, type InlineKeyboard } from "@/lib/telegram-bot.server";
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

/** Адрес экрана в Mini App для кнопки бота; null — origin не https (локальная разработка). */
export function promoWebAppUrl(appOrigin: string | null | undefined, path: string): string | null {
  const origin = (appOrigin ?? "").trim().replace(/\/+$/, "");
  return /^https:\/\/[^/]+$/.test(origin) ? `${origin}${path}` : null;
}

function webAppButton(text: string, url: string | null): InlineKeyboard | undefined {
  return url ? { inline_keyboard: [[{ text, web_app: { url } }]] } : undefined;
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
  snippets: PromoSnippetRow[],
  appOrigin?: string | null
): Promise<boolean> {
  const chatId = adminChatId();
  if (!chatId) return false;
  try {
    const sent = await sendTelegramBotMessage({
      chatId,
      text: buildNewPromoOrderText(order, snippets),
      replyMarkup: webAppButton("Открыть заказ", promoWebAppUrl(appOrigin, `/admin/promo/${order.id}`))
    });
    if (!sent.ok) console.error("[promo] notify admin:", sent.error);
    return sent.ok;
  } catch (e) {
    console.error("[promo] notify admin:", e instanceof Error ? e.message : e);
    return false;
  }
}

/** Текст клиенту о смене статуса заказа. null — о таком статусе не пишем. */
export function buildPromoStatusText(
  order: Pick<PromoOrderRow, "id" | "artist" | "title">,
  status: PromoOrderRow["status"]
): string | null {
  const what = `«${escapeHtml(order.title ?? "")}» — ${escapeHtml(order.artist ?? "")}`;
  if (status === "in_progress") {
    return `✅ <b>Оплата получена</b>\n\nЗаказ промо #${order.id}, ${what}. Делаем ролики и пришлём их сюда, как только будут готовы.`;
  }
  if (status === "cancelled") {
    return `Заказ промо #${order.id}, ${what}, отменён.\n\nЕсли это ошибка, напишите менеджеру.`;
  }
  return null;
}

/**
 * Сообщение клиенту о смене статуса. Без Telegram (веб-аккаунт) — пропускаем:
 * статус виден во вкладке «Мои заказы». Ошибки не пробрасываются.
 */
export async function notifyClientPromoStatus(
  order: Pick<PromoOrderRow, "id" | "artist" | "title" | "telegram_id">,
  status: PromoOrderRow["status"],
  appOrigin?: string | null
): Promise<boolean> {
  const chatId = order.telegram_id == null ? null : String(order.telegram_id);
  const text = buildPromoStatusText(order, status);
  if (!chatId || !/^\d+$/.test(chatId) || !text) return false;
  try {
    const sent = await sendTelegramBotMessage({
      chatId,
      text,
      replyMarkup: webAppButton("Мои заказы", promoWebAppUrl(appOrigin, "/promo?view=orders"))
    });
    if (!sent.ok) console.error("[promo] notify client:", sent.error);
    return sent.ok;
  } catch (e) {
    console.error("[promo] notify client:", e instanceof Error ? e.message : e);
    return false;
  }
}
