import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseMock, filterValue, type MockCall } from "./helpers/supabase-mock";
import { inviteNextRelease, offerBeforeRelease, releaseDateWindow } from "@/lib/server/release-followups";

const notifyArtist = vi.fn();
vi.mock("../lib/server/artist-notify", () => ({ notifyArtist: (...a: unknown[]) => notifyArtist(...a) }));

const NOW = new Date("2026-12-22T07:00:00Z");
const row = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  title: "Лето",
  status: "ready",
  telegram_id: 1,
  smart_link: "https://band.link/x",
  release_date: "2026-12-30",
  created_at: "2026-11-20T10:00:00Z",
  ...over
});

type Tables = {
  releases?: unknown[];
  newer?: unknown[];
  logs?: unknown[];
  kits?: unknown[];
  orders?: unknown[];
  promo?: boolean;
  insertError?: boolean;
};
function db(t: Tables) {
  return createSupabaseMock((c: MockCall) => {
    if (c.op === "insert") return { data: null, error: t.insertError ? { message: "x" } : null };
    if (c.table === "releases") return { data: (filterValue(c, "in", "telegram_id") ? t.newer : t.releases) ?? [], error: null };
    if (c.table === "release_logs") return { data: t.logs ?? [], error: null };
    if (c.table === "release_press_kits") return { data: t.kits ?? [], error: null };
    if (c.table === "promo_orders") return { data: t.orders ?? [], error: null };
    return { data: { is_enabled: t.promo ?? true }, error: null };
  });
}
const buttons = (i = 0) =>
  (notifyArtist.mock.calls[i][3] as { replyMarkup: { inline_keyboard: Array<Array<{ url: string }>> } }).replyMarkup.inline_keyboard.map(
    (r) => r[0].url.split("startapp=")[1]
  );

beforeEach(() => {
  notifyArtist.mockReset();
  notifyArtist.mockResolvedValue(true);
});

it("окно дат включает последний день в обоих форматах", () => {
  const w = releaseDateWindow(NOW, { from: 3, to: 14 });
  expect(w.from).toBe("2026-12-25");
  expect("2027-01-05" <= w.to && "2027-01-05T00:00:00" <= w.to).toBe(true);
  expect("2027-01-06" <= w.to).toBe(false);
});

describe("до выхода", () => {
  it("предлагает питчинг и ролик и ставит отметку", async () => {
    const m = db({ releases: [row("a")] });
    expect(await offerBeforeRelease(m.client as never, NOW)).toEqual({ candidates: 1, sent: 1 });
    expect(buttons()).toEqual(["pitching", "promo"]);
    expect(m.calls.find((c) => c.op === "insert")?.payload).toEqual([
      { release_id: "a", stage: "bot_before_release", status: "sent", error_message: null }
    ]);
  });
  it("не предлагает то, что уже сделано или закрыто", async () => {
    await offerBeforeRelease(db({ releases: [row("a")], kits: [{ release_id: "a" }] }).client as never, NOW);
    expect(buttons()).toEqual(["promo"]);
    await offerBeforeRelease(db({ releases: [row("a")], orders: [{ telegram_id: "1" }] }).client as never, NOW);
    expect(buttons(1)).toEqual(["pitching"]);
    await offerBeforeRelease(db({ releases: [row("a", { smart_link: null })], promo: false }).client as never, NOW);
    expect(notifyArtist).toHaveBeenCalledTimes(2);
  });
  it("второй раз не пишет; если отметка не записалась — тоже", async () => {
    await offerBeforeRelease(db({ releases: [row("a")], logs: [{ release_id: "a" }] }).client as never, NOW);
    await offerBeforeRelease(db({ releases: [row("a")], insertError: true }).client as never, NOW);
    expect(notifyArtist).not.toHaveBeenCalled();
  });
  it("два релиза одного артиста — одно сообщение за раз", async () => {
    await offerBeforeRelease(db({ releases: [row("a"), row("b")] }).client as never, NOW);
    expect(notifyArtist).toHaveBeenCalledTimes(1);
  });
});

describe("после выхода", () => {
  it("зовёт выпустить следующий с данными последнего релиза", async () => {
    const rows = [row("a"), row("b", { created_at: "2026-11-21T10:00:00Z" })];
    const m = db({ releases: rows, newer: rows });
    expect((await inviteNextRelease(m.client as never, NOW)).sent).toBe(1);
    expect(buttons()).toEqual(["n_b"]);
    expect(m.calls.find((c) => c.op === "insert")?.payload).toHaveLength(2);
  });
  it("молчит, если артист уже начал новый", async () => {
    const m = db({ releases: [row("a")], newer: [row("a"), row("z", { created_at: "2026-12-10T10:00:00Z" })] });
    expect((await inviteNextRelease(m.client as never, NOW)).sent).toBe(0);
  });
});
