import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseMock } from "./helpers/supabase-mock";
import { verifyAdminDownloadUrl } from "@/lib/admin-download-token";
import { buildTafReleases, filterTafReleases } from "@/lib/taf-releases";

const db = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("../lib/admin-release-api-guard", () => ({
  requireAdminSupabaseClient: async () => ({ ok: true, supabase: db.client })
}));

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

describe("GET /api/admin/taf-releases", () => {
  let calls: string[];
  let expired: boolean;
  beforeEach(() => {
    vi.resetModules();
    calls = [];
    expired = false;
    vi.stubEnv("TAF_CABINET_EMAIL", "test@example.com");
    vi.stubEnv("TAF_CABINET_PASSWORD", "test-only");
    vi.stubEnv("TELEGRAM_BOT_TOKEN", "123:test-token");
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.client = createSupabaseMock(() => ({ data: [OUR], error: null })).client;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
      const u = new URL(url);
      calls.push(`${init.method ?? "GET"} ${u.pathname.replace("/api/sublabels/omf", "")}`);
      if (u.pathname === "/api/auth/login") {
        expired = false;
        return new Response("{}", { headers: { "Set-Cookie": "sid=abc" } });
      }
      if (expired) return Response.json({ detail: "сессия" }, { status: 401 });
      if (u.pathname.endsWith("/cover")) return new Response("img", { headers: { "Content-Type": "image/png" } });
      return Response.json({ releases: u.pathname.endsWith("/published") ? published : requests });
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("только читает, обложки по подписи, вход один на всё", async () => {
    const list = await import("@/app/api/admin/taf-releases/route");
    const cover = await import("@/app/api/admin/taf-releases/cover/route");
    const json = await (await list.GET(new NextRequest("http://localhost/api/admin/taf-releases"))).json();
    expect(json.rows).toHaveLength(5);
    const src = `http://localhost${json.rows.find((r: { key: string }) => r.key === "published-500").coverUrl}`;
    expect(verifyAdminDownloadUrl(src)).toBe(true);
    expect(verifyAdminDownloadUrl(src.replace("id=500", "id=501"))).toBe(false);
    const res = await cover.GET(new NextRequest(src));
    expect([res.status, res.headers.get("content-type")]).toEqual([200, "image/png"]);
    expect(calls).toEqual(["POST /api/auth/login", "GET /releases", "GET /published", "GET /published/500/cover"]);
  });

  it("сессия истекла — входит заново; кривой id обложки не пускает", async () => {
    const list = await import("@/app/api/admin/taf-releases/route");
    const cover = await import("@/app/api/admin/taf-releases/cover/route");
    const req = () => new NextRequest("http://localhost/api/admin/taf-releases");
    await list.GET(req());
    expired = true;
    expect((await list.GET(req())).status).toBe(200);
    expect(calls.filter((c) => c.includes("login"))).toHaveLength(2);
    const bad = await cover.GET(new NextRequest("http://localhost/api/admin/taf-releases/cover?kind=releases&id=..%2F1"));
    expect(bad.status).toBe(404);
  });
});
