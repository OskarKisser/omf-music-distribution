import type { SupabaseClient } from "@supabase/supabase-js";
import { isPitchingOpen } from "@/lib/press-kit";
import { loadPromoSettings } from "@/lib/promo/settings.server";
import { notifyArtist } from "@/lib/server/artist-notify";
import { moscowToday } from "@/lib/server/daily-bot-jobs";
import { beforeReleaseMessage, nextReleaseMessage } from "@/lib/server/release-notify-texts";
import type { InlineKeyboardButton } from "@/lib/telegram-bot.server";
import { widgetAppUrl } from "@/lib/widgets/service";
import { getReleaseDisplayTitle, type ReleaseRecord } from "@/repositories/releases/types";

/**
 * Сообщения вокруг выхода: до него — питчинг и промо, через несколько недель — следующий релиз.
 * Каждое уходит один раз на релиз; отметка — строка в `release_logs` с этим `stage`.
 */
const STAGE_BEFORE = "bot_before_release";
const STAGE_NEXT = "bot_next_release";

/** До выхода: не раньше чем за 14 дней и не позже чем за 3 — иначе ролик и питчинг уже не успеть. */
const BEFORE_DAYS = { from: 3, to: 14 };
/** После выхода: окно в неделю, чтобы пропущенный запуск cron ничего не терял. */
const AFTER_DAYS = { from: -28, to: -21 };
const BATCH_LIMIT = 100;

type JobResult = { candidates: number; sent: number };
type Row = ReleaseRecord & { telegram_id: string | number };

function shiftDay(ymd: string, days: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Границы для текстовой `release_date` («2026-11-05» или «2026-11-05T00:00:00»): последний день входит целиком. */
export function releaseDateWindow(now: Date, days: { from: number; to: number }): { from: string; to: string } {
  const today = moscowToday(now);
  return { from: shiftDay(today, days.from), to: `${shiftDay(today, days.to)}T99` };
}

/** Вышедшие или принятые релизы с датой в окне, которым это сообщение ещё не отправляли. */
async function loadCandidates(admin: SupabaseClient, stage: string, window: { from: string; to: string }): Promise<Row[]> {
  const { data, error } = await admin
    .from("releases")
    .select("id, title, track_name, status, telegram_id, user_uuid, smart_link, release_date, created_at")
    .eq("status", "ready")
    .gte("release_date", window.from)
    .lte("release_date", window.to)
    .is("takedown_requested_at", null)
    .not("telegram_id", "is", null)
    .order("release_date", { ascending: true })
    .limit(500);
  if (error) throw new Error(`${stage}: ${error.message}`);
  const rows = (data ?? []) as unknown as Row[];
  if (rows.length === 0) return [];

  const { data: logs, error: logErr } = await admin
    .from("release_logs")
    .select("release_id")
    .eq("stage", stage)
    .in("release_id", rows.map((r) => r.id));
  // Не знаем, писали ли уже, — лучше промолчать, чем написать дважды.
  if (logErr) throw new Error(`${stage} logs: ${logErr.message}`);
  const done = new Set((logs ?? []).map((l) => (l as { release_id: string }).release_id));
  return rows.filter((r) => !done.has(r.id));
}

/** Отмечаем до отправки: при сбое лучше не написать, чем написать дважды. */
async function markSent(admin: SupabaseClient, stage: string, releaseIds: string[]): Promise<boolean> {
  const { error } = await admin
    .from("release_logs")
    .insert(releaseIds.map((release_id) => ({ release_id, stage, status: "sent", error_message: null })));
  if (error) console.error(`[followups] ${stage} mark:`, error.message);
  return !error;
}

function groupByArtist(rows: Row[]): Row[][] {
  const map = new Map<string, Row[]>();
  for (const r of rows) {
    const key = String(r.telegram_id);
    map.set(key, [...(map.get(key) ?? []), r]);
  }
  return [...map.values()].slice(0, BATCH_LIMIT);
}

/** За 3–14 дней до выхода: предложить питчинг и промо-ролик, если артист ими ещё не воспользовался. */
export async function offerBeforeRelease(admin: SupabaseClient, now: Date = new Date()): Promise<JobResult> {
  const rows = await loadCandidates(admin, STAGE_BEFORE, releaseDateWindow(now, BEFORE_DAYS));
  if (rows.length === 0) return { candidates: 0, sent: 0 };

  const [promo, kits, orders] = await Promise.all([
    loadPromoSettings(admin),
    admin.from("release_press_kits").select("release_id").in("release_id", rows.map((r) => r.id)),
    admin
      .from("promo_orders")
      .select("telegram_id")
      .in("telegram_id", [...new Set(rows.map((r) => r.telegram_id))])
      .in("status", ["awaiting_payment", "in_progress", "ready"])
      .gte("created_at", new Date(now.getTime() - 30 * 24 * 36e5).toISOString())
  ]);
  if (kits.error) throw new Error(`press kits: ${kits.error.message}`);
  if (orders.error) throw new Error(`promo orders: ${orders.error.message}`);
  const pitched = new Set((kits.data ?? []).map((k) => (k as { release_id: string }).release_id));
  const ordered = new Set((orders.data ?? []).map((o) => String((o as { telegram_id: unknown }).telegram_id)));

  let sent = 0;
  // Одному артисту за раз — одно сообщение, про ближайший релиз; про следующий напишем завтра.
  for (const [row] of groupByArtist(rows.filter((r) => offerFor(r).pitching || offerFor(r).promo))) {
    const offer = offerFor(row);
    if (!(await markSent(admin, STAGE_BEFORE, [row.id]))) continue;
    const buttons: InlineKeyboardButton[][] = [];
    if (offer.pitching) buttons.push([{ text: "Отправить на питчинг", url: `${widgetAppUrl()}?startapp=pitching` }]);
    if (offer.promo) buttons.push([{ text: "Заказать ролик", url: `${widgetAppUrl()}?startapp=promo` }]);
    const text = beforeReleaseMessage(getReleaseDisplayTitle(row), row.release_date, offer);
    if (await notifyArtist(row, text, "next_release", { replyMarkup: { inline_keyboard: buttons } })) sent += 1;
  }
  return { candidates: rows.length, sent };

  function offerFor(r: Row) {
    return {
      pitching: isPitchingOpen(r.status, r.smart_link) && !pitched.has(r.id),
      promo: promo.is_enabled && !ordered.has(String(r.telegram_id))
    };
  }
}

/** Через 3–4 недели после выхода: позвать выпустить следующий, если артист его ещё не начал. */
export async function inviteNextRelease(admin: SupabaseClient, now: Date = new Date()): Promise<JobResult> {
  const rows = await loadCandidates(admin, STAGE_NEXT, releaseDateWindow(now, AFTER_DAYS));
  if (rows.length === 0) return { candidates: 0, sent: 0 };

  const { data, error } = await admin
    .from("releases")
    .select("telegram_id, created_at")
    .in("telegram_id", [...new Set(rows.map((r) => r.telegram_id))])
    .gte("created_at", rows.map((r) => String(r.created_at)).sort()[0])
    .limit(5000);
  if (error) throw new Error(`newer releases: ${error.message}`);
  const newest = new Map<string, number>();
  for (const r of (data ?? []) as Array<{ telegram_id: unknown; created_at: string }>) {
    const key = String(r.telegram_id);
    newest.set(key, Math.max(newest.get(key) ?? 0, Date.parse(r.created_at)));
  }

  let sent = 0;
  for (const group of groupByArtist(rows)) {
    const last = group.reduce((a, b) => (Date.parse(String(b.created_at)) > Date.parse(String(a.created_at)) ? b : a));
    // Уже начал или отправил что-то новее — звать незачем.
    if ((newest.get(String(last.telegram_id)) ?? 0) > Date.parse(String(last.created_at))) continue;
    if (!(await markSent(admin, STAGE_NEXT, group.map((r) => r.id)))) continue;
    const button = { text: "Начать новый релиз", url: `${widgetAppUrl()}?startapp=n_${last.id}` };
    const text = nextReleaseMessage(getReleaseDisplayTitle(last));
    if (await notifyArtist(last, text, "next_release", { replyMarkup: { inline_keyboard: [[button]] } })) sent += 1;
  }
  return { candidates: rows.length, sent };
}
