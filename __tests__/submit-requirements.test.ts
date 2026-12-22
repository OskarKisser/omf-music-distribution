import { describe, expect, it, vi } from "vitest";
import { metadataSchema } from "@/features/release/createRelease/schemas";
import { isAuthorName } from "@/lib/release-rights";
import { collectSubmitProblems } from "@/lib/submit-requirements";

vi.mock("../lib/supabase-lazy", () => ({ loadSupabaseBrowser: vi.fn() }));
const { buildReleaseRowPatchFromMetadata } = await import("@/features/release/createRelease/actions/draft");

const release = {
  genre: "Hip-Hop/Rap",
  performance_language: "EN",
  release_date: "2099-01-01",
  artwork_url: "https://x/c.jpg",
  author_full_name: "Иванов Иван Иванович",
  music_author: "6ix",
  license_type: "lease",
  explicit: true
};
const wav = { file_path: "https://x/0.wav", explicit: false };

describe("проверка перед отправкой", () => {
  it("полный релиз проходит", () => {
    expect(collectSubmitProblems(release, [wav])).toEqual([]);
  });

  it.each([
    ["genre", "Other", /жанр/],
    ["performance_language", null, /язык/],
    ["performance_language", "Other", /язык/],
    ["release_date", null, /дату/],
    ["artwork_url", null, /обложку/],
    ["author_full_name", "—", /ФИО/],
    ["music_author", "-", /автора бита/],
    ["license_type", null, /бита/]
  ])("%s = %s не проходит", (field, value, message) => {
    const problems = collectSubmitProblems({ ...release, [field]: value }, [wav]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(message);
  });

  it("альбом: нужен WAV у каждого трека и пометка, где мат", () => {
    expect(collectSubmitProblems(release, [wav, { file_path: null, explicit: false }])).toHaveLength(2);
    expect(collectSubmitProblems(release, [wav, { ...wav, explicit: true }])).toEqual([]);
  });
});

describe("анкета", () => {
  const form = {
    releaseTitle: "Трек",
    releaseType: "single",
    genre: "Pop",
    subgenre: "",
    language: "EN",
    label: "OMF",
    primaryArtist: "Артист",
    releaseDate: "2099-01-01",
    explicit: false,
    authorFullName: "Иванов Иван",
    musicAuthor: "Петров Пётр",
    licenseType: "lease",
    tiktokStart: "0:45"
  };

  it("язык из формы попадает в базу", () => {
    const data = metadataSchema.parse(form);
    expect(buildReleaseRowPatchFromMetadata(data, null, [])).toMatchObject({ performance_language: "EN" });
  });

  it.each([["musicAuthor", "-"], ["genre", "Other"], ["language", "Other"]])("%s = %s не пускает дальше", (field, value) => {
    expect(metadataSchema.safeParse({ ...form, [field]: value }).success).toBe(false);
  });

  it("ник битмейкера подходит, отписка нет", () => {
    expect(["yung lean", "808 Mafia", "Ли Bo"].every(isAuthorName)).toBe(true);
    expect(["-", "...", "нет", "Не знаю", "1", ""].some(isAuthorName)).toBe(false);
  });
});
