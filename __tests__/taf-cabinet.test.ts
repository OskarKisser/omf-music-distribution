import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseMock } from "./helpers/supabase-mock";
import type { AdminReleaseRow } from "@/lib/admin-release-metadata";
import { buildCabinetPayload } from "@/lib/taf-cabinet-payload";
import { PERFORMANCE_LANGUAGE_OPTIONS } from "@/lib/performance-language";
import { GENRE_OPTIONS } from "@/lib/release-rights";
import type { ReleaseTrackRow } from "@/repositories/releases/types";

const db = vi.hoisted(() => ({ client: null as unknown }));
const download = vi.hoisted(() => vi.fn());
vi.mock("../lib/admin-release-api-guard", () => ({
  requireAdminSupabaseClient: async () => ({ ok: true, supabase: db.client })
}));
vi.mock("../lib/supabase-storage-download", async (orig) => ({
  ...(await orig<typeof import("../lib/supabase-storage-download")>()),
  downloadStorageObjectBytes: download
}));

const { POST } = await import("@/app/api/admin/releases/[releaseId]/send-cabinet/route");

const ID = "1a2b3c4d-0000-4000-8000-000000000001";
const release = {
  id: ID,
  status: "ready",
  title: "След",
  artist_name: "Dunlu",
  genre: "Hip-Hop/Rap",
  release_date: "2027-01-12",
  performance_language: "RU",
  license_type: "own",
  author_full_name: "Иванов Иван",
  tiktok_start_sec: 42,
  artwork_url: "https://x/cover.jpg",
  artist_links: { yandex: "https://music.yandex.ru/artist/1" },
  collaborators: [{ name: "Guest", role: "featuring" }]
} as unknown as AdminReleaseRow;
const track = (index: number, title: string) =>
  ({ id: `t${index}`, index, title, explicit: index === 0, file_path: `https://x/${index}.wav`, lyrics: "ла" }) as unknown as ReleaseTrackRow;

describe("поля для кабинета", () => {
  it("сингл: словарь жанров, копирайты, фит, авторы, превью", () => {
    const { payload, warnings } = buildCabinetPayload(release, [track(0, "След")]);
    expect(payload).toMatchObject({
      genre: "RAP/HIP HOP",
      release_date: "2027-01-12",
      c_line: "© 2027 OMF",
      p_line: "℗ 2027 OMF",
      artist_links: { dunlu: { name: "Dunlu", yandex: "https://music.yandex.ru/artist/1" } }
    });
    expect(payload.tracks[0]).toMatchObject({
      preview_start: "00:42",
      language: "Russian",
      is_explicit: true,
      artists: [{ name: "Dunlu", role: "main" }, { name: "Guest", role: "feat" }],
      authors: [{ role: "composer", share: 100 }, { role: "lyricist", share: 0 }]
    });
    expect(warnings).toEqual(["отметь использование AI и упоминание наркотиков"]);
  });

  it("чего не знаем — не выдумываем, а просим проверить", () => {
    const { payload, warnings } = buildCabinetPayload(
      { ...release, genre: "Other", license_type: "lease", music_author: "beatmaker" } as AdminReleaseRow,
      [track(1, "B"), track(0, "A")]
    );
    expect(payload.tracks.map((t) => t.title)).toEqual(["A", "B"]);
    expect(payload.genre).toBe("");
    expect(payload.tracks[0].authors.map((a) => a.share)).toEqual([null, null]);
    expect(payload.tracks[0].artists).toHaveLength(1);
    expect(warnings).toEqual(
      expect.arrayContaining(["выбери жанр", "проверь авторов и укажи доли", "расставь фиты по трекам"])
    );
  });
});

describe("альбом", () => {
  it("общие текст и мат не приписывает трекам наугад, а подсказывает", () => {
    const bare = [0, 1].map((i) => ({ ...track(i, `T${i}`), explicit: false, lyrics: "" }));
    const { payload, warnings } = buildCabinetPayload({ ...release, explicit: true, lyrics: "общий" } as AdminReleaseRow, bare);
    expect(payload.tracks.map((t) => [t.is_explicit, t.lyrics])).toEqual([[false, ""], [false, ""]]);
    expect(warnings).toEqual(expect.arrayContaining(["добавь тексты к трекам", "отметь мат у нужных треков"]));
  });
});

describe("анкета и словарь кабинета совпадают", () => {
  it("каждый жанр и язык из формы уходит непустым", () => {
    for (const { value } of GENRE_OPTIONS) {
      expect(buildCabinetPayload({ ...release, genre: value } as AdminReleaseRow, [track(0, "A")]).payload.genre, value).not.toBe("");
    }
    for (const lang of PERFORMANCE_LANGUAGE_OPTIONS.filter((l) => l !== "Instrumental")) {
      const { payload } = buildCabinetPayload({ ...release, performance_language: lang } as AdminReleaseRow, [track(0, "A")]);
      expect(payload.tracks[0].language, lang).not.toBe("");
    }
  });

  it("фиты уходят в свой трек, прочерк вместо битмейкера — нет", () => {
    const tracks = [
      { ...track(0, "A"), featuring_artists: [] },
      { ...track(1, "B"), featuring_artists: ["Guest"] }
    ] as ReleaseTrackRow[];
    const { payload, warnings } = buildCabinetPayload(
      { ...release, license_type: "lease", music_author: "-", performance_language: null } as unknown as AdminReleaseRow,
      tracks
    );
    expect(payload.tracks.map((t) => t.artists.filter((a) => a.role === "feat").map((a) => a.name))).toEqual([[], ["Guest"]]);
    expect(payload.tracks[0].authors.map((a) => a.role)).toEqual(["lyricist"]);
    expect(warnings).toEqual(expect.arrayContaining(["укажи композитора", "проверь язык текста"]));
    expect(warnings).not.toContain("расставь фиты по трекам");
  });
});

describe("язык", () => {
  const first = (performance_language: string) =>
    buildCabinetPayload({ ...release, performance_language } as AdminReleaseRow, [track(0, "A")]).payload.tracks[0];

  it("значения мастера ложатся на словарь кабинета, у инструментала нет автора текста", () => {
    expect([first("EN"), first("UA"), first("KZ")].map((t) => t.language)).toEqual(["English", "Ukrainian", "Kazakh"]);
    expect(first("Instrumental")).toMatchObject({ is_instrumental: true, language: "", authors: [{ role: "composer" }] });
  });
});

describe("черновик в кабинете", () => {
  let calls: string[];
  let list: unknown[];
  let failLogin: boolean;

  const useRelease = (row: unknown, tracks: unknown[]) => {
    db.client = createSupabaseMock((c) => ({ data: c.table === "tracks" ? tracks : row, error: null })).client;
  };
  const send = () =>
    POST(new NextRequest(`http://localhost/api/admin/releases/${ID}/send-cabinet`, { method: "POST" }), {
      params: Promise.resolve({ releaseId: ID })
    });

  beforeEach(() => {
    calls = [];
    list = [];
    failLogin = false;
    vi.stubEnv("TAF_CABINET_EMAIL", "test@example.com");
    vi.stubEnv("TAF_CABINET_PASSWORD", "test-only");
    vi.spyOn(console, "error").mockImplementation(() => {});
    download.mockReset().mockResolvedValue({ data: new ArrayBuffer(8), contentType: null });
    useRelease(release, [track(0, "A"), track(1, "B")]);
    vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
      const path = new URL(url).pathname;
      calls.push(`${init.method ?? "GET"} ${path.replace("/api/sublabels/omf", "")}`);
      expect((init.headers as Record<string, string>).Origin).toBe("https://tafbusiness.com");
      if (path === "/api/auth/login") {
        if (failLogin) return Response.json({ detail: "Неверный пароль" }, { status: 401 });
        return new Response("{}", { headers: { "Set-Cookie": "sid=abc; HttpOnly; Path=/" } });
      }
      expect((init.headers as Record<string, string>).cookie).toBe("sid=abc");
      if (path.endsWith("/releases") && init.method === "POST") {
        const body = JSON.parse(String(init.body));
        return Response.json({
          id: 9,
          status: "draft",
          note_to_label: body.note_to_label,
          tracks: body.tracks.map((t: { position: number }) => ({ id: 100 + t.position, position: t.position }))
        });
      }
      if (path.endsWith("/releases")) return Response.json({ releases: list });
      return Response.json({ track: {} });
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("создаёт черновик, грузит обложку и WAV, в дистрибуцию не отправляет", async () => {
    const json = await (await send()).json();
    expect(json).toMatchObject({ ok: true, done: true, uploaded: 3, total: 3 });
    expect(calls).toEqual([
      "POST /api/auth/login",
      "GET /releases",
      "POST /releases",
      "POST /releases/9/cover",
      "POST /releases/9/tracks/101/audio",
      "POST /releases/9/tracks/102/audio"
    ]);
  });

  it("повтор: догружает только недостающее, поля не переписывает", async () => {
    list = [
      {
        id: 9,
        status: "draft",
        note_to_label: `пресейв! OMF ID: ${ID}`,
        has_cover: true,
        tracks: [{ id: 101, position: 1, has_audio: true }, { id: 102, position: 2 }]
      }
    ];
    expect(await (await send()).json()).toMatchObject({ done: true });
    expect(calls.slice(2)).toEqual(["POST /releases/9/tracks/102/audio"]);
  });

  it("альбом: WAV попадает в свой трек, даже если кабинет вернул треки не по порядку", async () => {
    list = [
      {
        id: 9,
        status: "draft",
        note_to_label: `OMF ID: ${ID}`,
        has_cover: true,
        tracks: [{ id: 700, position: 3 }, { id: 900, position: 1 }, { id: 800, position: 2 }]
      }
    ];
    useRelease(release, [track(2, "C"), track(0, "A"), track(1, "B")]);
    await send();
    expect(download.mock.calls.map((c) => c[1])).toEqual(["https://x/0.wav", "https://x/1.wav", "https://x/2.wav"]);
    expect(calls.slice(2).map((c) => c.match(/tracks\/(\d+)/)?.[1])).toEqual(["900", "800", "700"]);
  });

  it("короткий 502 переживает сам, но черновик вслепую не повторяет", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const ok = globalThis.fetch;
    const failed = new Set<string>();
    vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
      const key = `${init.method ?? "GET"} ${new URL(url).pathname}`;
      if (failed.has(key)) return ok(url, init);
      failed.add(key);
      return new Response(null, { status: 502 });
    });
    const first = send();
    await vi.runAllTimersAsync();
    expect((await first).status).toBe(502);
    expect(calls.filter((c) => c === "POST /releases")).toEqual([]);
    const second = send();
    await vi.runAllTimersAsync();
    vi.useRealTimers();
    expect(await (await second).json()).toMatchObject({ done: true, uploaded: 3 });
  });

  it("уже отправленный релиз не трогает, заведённый руками не дублирует", async () => {
    list = [{ id: 9, status: "submitted", note_to_label: `OMF ID: ${ID}` }];
    expect((await send()).status).toBe(200);
    list = [{ id: 6, status: "submitted", title: "след", primary_artists: ["DUNLU"], note_to_label: "" }];
    expect((await send()).status).toBe(409);
    expect(calls.filter((c) => c.startsWith("POST /releases"))).toEqual([]);
  });

  it("непринятый релиз, нет WAV, нет доступа: в кабинет не ходим", async () => {
    useRelease({ ...release, status: "processing" }, [track(0, "A")]);
    expect((await send()).status).toBe(409);
    useRelease(release, [{ ...track(0, "A"), file_path: null }]);
    expect((await send()).status).toBe(409);
    vi.stubEnv("TAF_CABINET_PASSWORD", "");
    expect((await send()).status).toBe(503);
    expect(calls).toEqual([]);
  });

  it("ошибка входа понятна и не содержит пароля", async () => {
    failLogin = true;
    const res = await send();
    expect(res.status).toBe(502);
    const text = await res.text();
    expect(text).toContain("Неверный пароль");
    expect(text).not.toContain("test-only");
  });
});
