import { NextRequest } from "next/server";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseMock } from "./helpers/supabase-mock";
import { buildTafReleases, filterTafReleases } from "@/lib/taf-releases";

const db = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("../lib/admin-release-api-guard", () => ({
  requireAdminSupabaseClient: async () => ({ ok: true, supabase: db.client })
}));

const blob = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }));
vi.mock("@vercel/blob", async (orig) => ({ ...(await orig<typeof import("@vercel/blob")>()), ...blob }));

const route = await import("@/app/api/admin/taf-releases/route");

const OUR = { id: "1a2b3c4d-0000-4000-8000-000000000001", title: "GRIT", track_name: null, artist_name: "NAPNIZE", smart_link: "https://band.link/grit" };
const requests = [
  { id: 1, title: "Вышел", status: "delivered", koala_release_id: "500", primary_artists: ["A"], release_date: "2026-10-01", has_cover: true },
  { id: 2, title: "По UPC", status: "delivered", upc: "0466", primary_artists: ["A"], release_date: "2026-10-02" },
  { id: 3, title: "Grit!", status: "submitted", cabinet_status_key: "moderation", note_to_label: `OMF ID: ${OUR.id}`, primary_artists: ["Napnize"], release_date: "2026-12-25", has_cover: true, tracks: [{}, {}] },
  { id: 4, title: "Назад", status: "rejected", error: "нет автора", primary_artists: ["B"], release_date: "2027-01-15" },
  { id: 5, title: "Черновик", status: "draft", primary_artists: ["B"], upc: "466", release_date: null }
];
const published = [
  { id: "500", title: "Вышел", artists: "A", upc: "111", release_date: "2026-10-01", tracks: [{ isrc: "RUAGW2600001" }] },
  { id: "501", title: "По UPC", artists: ["A"], upc: "466", release_date: "2026-10-02" }
];

describe("список релизов TAF", () => {
  const rows = buildTafReleases(requests, published, [OUR], (kind, id) => `/${kind}/${id}`);
  const get = (title: string) => rows.filter((r) => r.title === title);

  it("вышедший релиз и его заявка — одна строка, черновик с тем же UPC остаётся", () => {
    expect(rows).toHaveLength(5);
    expect(get("Вышел")).toMatchObject([{ key: "published-500", stage: "live", coverUrl: "/published/500", upc: "111" }]);
    expect(get("По UPC")).toHaveLength(1);
    expect(get("Черновик")).toMatchObject([{ stage: "draft", coverUrl: null, releaseDate: null }]);
  });

  it("узнаёт наш релиз, статус и причину возврата", () => {
    expect(get("Grit!")[0]).toMatchObject({
      ourReleaseId: OUR.id, smartLink: OUR.smart_link, stage: "work", statusLabel: "на модерации", trackCount: 2
    });
    expect(get("Назад")[0]).toMatchObject({ stage: "problem", note: "нет автора", ourReleaseId: null });
  });

  it("чужой релиз с тем же названием нашим не считает", () => {
    const [row] = buildTafReleases([], [{ id: "9", title: "GRIT", artists: "Другой" }], [OUR], () => null);
    expect(row.ourReleaseId).toBeNull();
  });

  it("незакрытую заявку вышедшего релиза прячет, а перевыпуск с далёкой датой оставляет", () => {
    const live = [{ id: "7", title: "VSILE", artists: "NAPNIZE", release_date: "2026-09-04" }];
    const request = (release_date: string) => ({ id: 4, title: "VSILE", status: "submitted", primary_artists: ["NAPNIZE"], release_date });
    expect(buildTafReleases([request("2026-09-11")], live, [], () => null).map((r) => r.key)).toEqual(["published-7"]);
    expect(buildTafReleases([request("2027-01-15")], live, [], () => null)).toHaveLength(2);
  });

  it("узнаёт наш сингл по названию трека", () => {
    const ours = { ...OUR, title: "Stop staring (freestyle)" };
    const p = { id: "8", title: "Stop staring", artists: "NAPNIZE", tracks: [{ title: "Stop staring (freestyle)" }] };
    expect(buildTafReleases([], [p], [ours], () => null)[0].ourReleaseId).toBe(OUR.id);
  });

  it("фильтр и поиск", () => {
    expect(filterTafReleases(rows, "live", "")).toHaveLength(2);
    expect(filterTafReleases(rows, "work", "")).toHaveLength(3);
    expect(filterTafReleases(rows, "all", "ruagw26 00001").map((r) => r.title)).toEqual(["Вышел"]);
  });
});

describe("/api/admin/taf-releases", () => {
  let calls: string[];
  let down: boolean;
  let stored: string | null;
  const snapshot = () => JSON.parse(stored!);
  const age = (ms: number) => {
    stored = JSON.stringify({ ...snapshot(), triedAt: new Date(Date.now() - ms).toISOString() });
  };
  const call = async (method: "GET" | "POST") => {
    const res = await route[method](new NextRequest("http://localhost/api/admin/taf-releases", { method }));
    return res.json();
  };

  beforeEach(async () => {
    calls = [];
    down = false;
    stored = null;
    blob.get.mockReset().mockImplementation(async () => (stored ? { statusCode: 200, stream: new Response(stored).body } : null));
    blob.put.mockReset().mockImplementation(async (_p: string, body: string) => {
      stored = body;
    });
    vi.stubEnv("TAF_CABINET_EMAIL", "test@example.com");
    vi.stubEnv("TAF_CABINET_PASSWORD", "test-only");
    vi.stubEnv("AUDIO_BLOB_READ_WRITE_TOKEN", "blob-test");
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.client = createSupabaseMock(() => ({ data: [OUR], error: null })).client;
    const png = await sharp({ create: { width: 300, height: 300, channels: 3, background: "red" } }).png().toBuffer();
    vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
      const u = new URL(url);
      calls.push(`${init.method ?? "GET"} ${u.pathname.replace("/api/sublabels/omf", "")}`);
      if (u.pathname === "/api/auth/login") {
        if (down) return Response.json({ detail: "Слишком много попыток входа" }, { status: 429 });
        return new Response("{}", { headers: { "Set-Cookie": "sid=abc" } });
      }
      if (/cover$|file$/.test(u.pathname)) {
        return u.pathname.includes("501") ? new Response(null, { status: 404 }) : new Response(new Uint8Array(png));
      }
      return Response.json({ releases: u.pathname.endsWith("/published") ? published : requests });
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("чтение не ходит в кабинет, обновление входит один раз и сохраняет маленькие обложки", async () => {
    expect(await call("GET")).toMatchObject({ ok: true, rows: [], syncedAt: null });
    expect(calls).toEqual([]);

    const fresh = await call("POST");
    expect(fresh).toMatchObject({ syncError: null, coversLeft: 0 });
    expect(fresh.rows).toHaveLength(5);
    expect(fresh.rows.find((r: { key: string }) => r.key === "published-500").coverUrl).toMatch(/^data:image\/webp;base64,/);
    expect(calls.filter((c) => c.includes("login"))).toHaveLength(1);
    expect(blob.put.mock.calls[0][2]).toMatchObject({ access: "private", token: "blob-test" });

    calls = [];
    expect((await call("GET")).rows).toHaveLength(5);
    // Сразу ещё раз — в кабинет не идём; позже — обложки второй раз не качаем.
    await call("POST");
    expect(calls).toEqual([]);
    age(10 * 60_000);
    await call("POST");
    expect(calls).toEqual(["POST /api/auth/login", "GET /releases", "GET /published"]);
  });

  it("кабинет не пускает — остаётся прежний список, повтор не раньше чем через 2 минуты", async () => {
    await call("POST");
    age(10 * 60_000);
    down = true;
    calls = [];
    const res = await call("POST");
    expect(res.syncError).toContain("Слишком много попыток");
    expect(res.rows).toHaveLength(5);
    await call("POST");
    expect(calls).toEqual(["POST /api/auth/login"]);
  });

  it("лишнего из кабинета не хранит", async () => {
    published.push({ id: "502", title: "X", artists: "A", submitted_by: "mail@example.com" } as never);
    await call("POST");
    published.pop();
    expect(stored).not.toContain("mail@example.com");
  });
});
