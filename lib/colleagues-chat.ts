import { escapeHtml } from "@/lib/telegram-bot.server";
import { getExpectedAdminTelegramId } from "@/lib/admin";

/**
 * Куда уходит форма релиза: группа коллег (TELEGRAM_COLLEAGUES_CHAT_ID, бот должен быть в ней),
 * а если она не задана — личный чат админа с ботом, откуда форму пересылают дальше.
 */
export function colleaguesChatId(): string | null {
  const raw = process.env.TELEGRAM_COLLEAGUES_CHAT_ID?.trim() ?? "";
  if (/^-?\d+$/.test(raw)) return raw;
  try {
    return String(getExpectedAdminTelegramId());
  } catch {
    return null;
  }
}

/** У Telegram предел 4096 символов на сообщение; запас — на теги и ссылку. */
const FORM_PART_MAX = 3500;

/** Делит форму по пустым строкам (блокам треков), а слишком длинный блок — по строкам. */
function splitForm(form: string, max: number): string[] {
  const parts: string[] = [];
  let cur = "";
  const add = (piece: string, sep: string) => {
    if (cur && cur.length + sep.length + piece.length > max) {
      parts.push(cur);
      cur = "";
    }
    cur = cur ? `${cur}${sep}${piece}` : piece;
  };
  for (const block of form.split("\n\n")) {
    if (block.length <= max) {
      add(block, "\n\n");
      continue;
    }
    block.split("\n").forEach((line, i) => {
      for (let at = 0; at === 0 || at < line.length; at += max) add(line.slice(at, at + max), i === 0 ? "\n\n" : "\n");
    });
  }
  if (cur) parts.push(cur);
  return parts;
}

/**
 * Сообщения в рабочий чат: шаблон «Форма релиза» как есть + ссылка на архив со всеми файлами.
 * Форма — моноширинным блоком, чтобы коллеги копировали её одним касанием. Большой альбом в одно
 * сообщение не помещается и уходит несколькими; ссылка на архив — в последнем.
 */
export function buildColleaguesMessages(params: { form: string; bundleUrl: string | null }): string[] {
  const messages = splitForm(params.form, FORM_PART_MAX).map((p) => `<pre>${escapeHtml(p)}</pre>`);
  if (params.bundleUrl) {
    messages[messages.length - 1] +=
      `\n\n📦 <a href="${escapeHtml(params.bundleUrl)}">Скачать архив</a> — форма, обложка, WAV и тексты. Ссылка работает 7 дней.`;
  }
  return messages;
}
