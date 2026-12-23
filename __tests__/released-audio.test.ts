import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseMock } from "./helpers/supabase-mock";

const list = vi.fn();
const deleteAudio = vi.fn();
vi.mock("@vercel/blob", () => ({ list: (...a: unknown[]) => list(...a) }));
vi.mock("../lib/release-audio-cleanup.server", () => ({
  deleteApprovedReleaseAudio: (_: unknown, id: string) => deleteAudio(id)
}));

import { purgeReleasedAudio, releasedAudioKeptUntil } from "@/lib/server/released-audio";

const MB = 1024 * 1024;
const NOW = new Date("2027-03-01T10:00:00Z");
const log = (release_id: string, stage: string, created_at: string) => ({ release_id, stage, created_at });

function db(logs: unknown[]) {
  return createSupabaseMock((c) => (c.op === "select" ? { data: logs, error: null } : { data: null, error: null }));
}
const purgedLogs = (d: ReturnType<typeof db>) =>
  d.calls.filter((c) => c.op === "insert").map((c) => (c.payload as { release_id: string }).release_id);

beforeEach(() => {
  list.mockReset().mockResolvedValue({ blobs: [], hasMore: false });
  deleteAudio.mockReset().mockResolvedValue(true);
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", "x");
  vi.stubEnv("AUDIO_BLOB_READ_WRITE_TOKEN", "");
});

describe("purgeReleasedAudio", () => {
  it("удаляет через 30 дней после ссылки и один раз; свежие не трогает", async () => {
    const d = db([
      log("old", "link_issued", "2027-01-20T10:00:00Z"),
      log("done", "link_issued", "2027-01-10T10:00:00Z"),
      log("done", "audio_purged", "2027-02-10T10:00:00Z"),
      log("fresh", "link_issued", "2027-02-20T10:00:00Z")
    ]);
    expect(await purgeReleasedAudio(d.client as never, NOW)).toEqual({ purged: 1, early: 0, failed: 0 });
    expect(deleteAudio.mock.calls).toEqual([["old"]]);
    expect(purgedLogs(d)).toEqual(["old"]);
  });

  it("место кончается: удаляет раньше срока самые давние и только пока нужно", async () => {
    const d = db([
      log("a", "link_issued", "2027-02-10T10:00:00Z"),
      log("b", "link_issued", "2027-02-15T10:00:00Z"),
      log("c", "link_issued", "2027-02-20T10:00:00Z")
    ]);
    list.mockResolvedValue({
      hasMore: false,
      blobs: [
        { pathname: "1/a/tracks/0.wav", size: 60 * MB },
        { pathname: "1/b/tracks/0.wav", size: 200 * MB },
        { pathname: "1/c/tracks/0.wav", size: 200 * MB },
        { pathname: "1/moderation/tracks/0.wav", size: 440 * MB }
      ]
    });
    expect(await purgeReleasedAudio(d.client as never, NOW)).toEqual({ purged: 2, early: 2, failed: 0 });
    expect(deleteAudio.mock.calls).toEqual([["a"], ["b"]]);
  });

  it("не удалилось — отметку не ставит, повторит в следующий раз", async () => {
    deleteAudio.mockResolvedValue(false);
    const d = db([log("old", "link_issued", "2027-01-20T10:00:00Z")]);
    expect(await purgeReleasedAudio(d.client as never, NOW)).toEqual({ purged: 0, early: 0, failed: 1 });
    expect(purgedLogs(d)).toEqual([]);
  });
});

describe("releasedAudioKeptUntil", () => {
  it("дата = первая ссылка + 30 дней; удалённые и старые релизы — null", async () => {
    const link = log("a", "link_issued", "2027-02-10T10:00:00Z");
    expect(await releasedAudioKeptUntil(db([link]).client as never, "a", NOW)).toBe("2027-03-12T10:00:00.000Z");
    expect(await releasedAudioKeptUntil(db([link, log("a", "audio_purged", "2027-02-11T10:00:00Z")]).client as never, "a", NOW)).toBeNull();
    expect(await releasedAudioKeptUntil(db([]).client as never, "a", NOW)).toBeNull();
  });
});
