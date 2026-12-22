import JSZip from "jszip";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseMock } from "./helpers/supabase-mock";
import type { AdminReleaseRow } from "@/lib/admin-release-metadata";
import { buildReleaseBundleEntries, releaseBundleFilename } from "@/lib/release-bundle";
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

const { GET } = await import("@/app/api/admin/releases/[releaseId]/bundle/route");

const ID = "1a2b3c4d-0000-4000-8000-000000000001";
const release = {
  id: ID,
  title: "Лето",
  track_name: "Лето",
  artist_name: "AC/DC",
  release_type: "ep",
  release_date: "2027-01-12T00:00:00",
  artwork_url: "https://x.supabase.co/a/cover.PNG?v=2",
  telegram_id: 777
} as unknown as AdminReleaseRow;
const track = (index: number, title: string, over: Record<string, unknown> = {}) =>
  ({ index, title, file_path: `https://x/${index}.wav`, lyrics: "", original_filename: "final_v3.wav", ...over }) as unknown as ReleaseTrackRow;

describe("архив для отгрузки", () => {
  it("имя архива: артист, название, дата", () => {
    expect(releaseBundleFilename(release)).toBe("AC_DC - Лето (12.01.2027).zip");
    expect(releaseBundleFilename({ ...release, release_date: "" })).toBe("AC_DC - Лето.zip");
  });

  it("треки по порядку, текст рядом со своим треком", () => {
    const names = buildReleaseBundleEntries(release, [track(1, "Ночь?"), track(0, "Утро", { lyrics: "ла-ла" })]).map((e) => e.name);
    expect(names).toEqual(["Форма релиза.txt", "Обложка.png", "01 - Утро.wav", "01 - Утро.txt", "02 - Ночь_.wav"]);
  });

  it("нехватка файлов видна в архиве", () => {
    const entries = buildReleaseBundleEntries({ ...release, artwork_url: "" }, [track(0, "Утро", { file_path: null })]);
    const note = entries.find((e) => e.name.startsWith("НЕ ХВАТАЕТ"));
    expect(note).toMatchObject({ content: expect.stringMatching(/обложка[\s\S]*WAV: 01 - Утро/) });
  });

  it("старый релиз без строк треков", () => {
    const names = buildReleaseBundleEntries({ ...release, audio_url: "https://x/m.wav", lyrics: "текст" }, []).map((e) => e.name);
    expect(names).toEqual(["Форма релиза.txt", "Обложка.png", "01 - Лето.wav", "Текст релиза.txt"]);
  });
});

describe("GET bundle", () => {
  const call = () => GET(new NextRequest(`http://x/api/admin/releases/${ID}/bundle`), { params: Promise.resolve({ releaseId: ID }) });
  beforeEach(() => {
    download.mockReset();
    db.client = createSupabaseMock((c) => ({ data: c.table === "releases" ? release : [track(0, "Утро", { lyrics: "ла" })], error: null })).client;
  });

  it("отдаёт целый ZIP без служебных данных", async () => {
    download.mockImplementation(async (_: unknown, url: string) => ({ data: new TextEncoder().encode(url).buffer }));
    const res = await call();
    expect(decodeURIComponent(res.headers.get("Content-Disposition") ?? "")).toContain("AC_DC - Лето (12.01.2027).zip");
    const zip = await JSZip.loadAsync(await res.arrayBuffer(), { checkCRC32: true });
    expect(Object.keys(zip.files)).toEqual(["Форма релиза.txt", "Обложка.png", "01 - Утро.wav", "01 - Утро.txt"]);
    expect(await zip.file("01 - Утро.wav")!.async("string")).toBe("https://x/0.wav");
    expect(await zip.file("Форма релиза.txt")!.async("string")).not.toContain("777");
  });

  it("файл не скачался — ошибка, а не обрезанный архив", async () => {
    download.mockRejectedValue(new Error("HTTP 404"));
    expect((await call()).status).toBe(502);
  });
});
