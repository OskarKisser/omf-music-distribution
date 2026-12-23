import { describe, expect, it } from "vitest";
import { buildColleagueReleaseForm, type AdminReleaseRow } from "@/lib/admin-release-metadata";
import { buildCabinetPayload } from "@/lib/taf-cabinet-payload";
import { parseTrackCredits, trackCreditsFromForm, trackCreditsToForm } from "@/lib/track-credits";
import { tracksSchema } from "@/features/release/createRelease/schemas";
import type { ReleaseTrackRow } from "@/repositories/releases/types";

const release = {
  id: "r1",
  release_type: "ep",
  title: "EP",
  artist_name: "Artist",
  genre: "Pop",
  release_date: "2027-01-12",
  performance_language: "RU",
  license_type: "own",
  author_full_name: "Иванов Иван",
  music_author: "Иванов Иван",
  tiktok_start_sec: 30,
  collaborators: []
} as unknown as AdminReleaseRow;
const track = (index: number, credits?: unknown) =>
  ({ id: `t${index}`, release_id: "r1", index, title: `T${index}`, explicit: false, file_path: "https://x/a.wav", lyrics: "ла", featuring_artists: [], credits }) as ReleaseTrackRow;
const own = { music_author: "Петров Пётр", license_type: "lease", tiktok_start_sec: 65 };

describe("поля трека", () => {
  it("форма ↔ база: пустое и мусор не сохраняются", () => {
    const form = { authorFullName: " ", musicAuthor: "Петров Пётр", licenseType: "lease", tiktokStart: "1:05" };
    expect(trackCreditsFromForm(form)).toEqual(own);
    expect(trackCreditsToForm(own)).toEqual({ ...form, authorFullName: "" });
    expect(trackCreditsFromForm(undefined)).toEqual({});
    expect(parseTrackCredits({ music_author: "—", license_type: "x", tiktok_start_sec: -1, evil: 1 })).toEqual({});
    expect(parseTrackCredits(null)).toBeNull();
  });

  it("схема: старый черновик без полей проходит, кривое время нет", () => {
    const base = { title: "T" };
    const ok = (credits?: unknown) => tracksSchema.safeParse({ tracks: [{ ...base, credits }] }).success;
    expect(ok()).toBe(true);
    expect(ok({})).toBe(true);
    expect(ok({ tiktokStart: "abc" })).toBe(false);
  });

  it("форма для коллег: у каждого трека свои данные и без «*»", () => {
    const text = buildColleagueReleaseForm(release, [track(0, {}), track(1, own)]);
    expect(text).not.toContain("*");
    expect(text).toContain("prod.: Иванов Иван, Петров Пётр");
    const second = text.split("Трек 2\n")[1];
    expect(second).toContain("ФИО артиста(-ов): Иванов Иван");
    expect(second).toContain("ТикТок: 1:05 (65 сек)");
    expect(second).toContain("Аренда / лизинг, автор бита: Петров Пётр");
  });

  it("кабинет TAF: авторы и превью по трекам", () => {
    const { payload, warnings } = buildCabinetPayload(release, [track(0, {}), track(1, own)]);
    expect(payload.tracks.map((t) => t.preview_start)).toEqual(["00:30", "01:05"]);
    expect(payload.tracks[0].authors.map((a) => [a.name, a.share])).toEqual([["Иванов Иван", 100], ["Иванов Иван", 0]]);
    expect(payload.tracks[1].authors).toEqual([
      { name: "Петров Пётр", role: "composer", share: null },
      { name: "Иванов Иван", role: "lyricist", share: null }
    ]);
    expect(warnings).toContain("проверь авторов и укажи доли");
  });
});
