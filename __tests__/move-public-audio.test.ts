import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseMock } from "./helpers/supabase-mock";

const put = vi.fn();
const del = vi.fn();
vi.mock("@vercel/blob", () => ({ put: (...a: unknown[]) => put(...a), del: (...a: unknown[]) => del(...a), list: vi.fn() }));
vi.mock("../lib/server/private-audio", () => ({
  privateAudioToken: () => "private-token",
  readableAudioUrl: async (u: string) => u
}));

import { movePublicAudio } from "@/lib/server/move-public-audio";

const OLD = "https://s.public.blob.vercel-storage.com/1/r/tracks/0.wav";
const NEW = "https://s.private.blob.vercel-storage.com/1/r/tracks/0.wav";
const file = { url: OLD, pathname: "1/r/tracks/0.wav", size: 5, track: { id: "t1", release: "A - B", status: "ready" } };
const updated = (rows: unknown[]) => createSupabaseMock(() => ({ data: rows, error: null }));
const serve = (copy: string) =>
  vi.stubGlobal("fetch", vi.fn(async (u: string) => new Response(u === OLD ? "sound" : copy)));

beforeEach(() => {
  put.mockReset().mockResolvedValue({ url: NEW });
  del.mockReset();
});

describe("movePublicAudio", () => {
  it("копия совпала: меняет ссылку и только потом удаляет оригинал", async () => {
    serve("sound");
    const d = updated([{ id: "t1" }]);
    await movePublicAudio(d.client as never, file);
    expect(put.mock.calls[0][2]).toMatchObject({ access: "private", token: "private-token", addRandomSuffix: false });
    expect(d.calls[0]).toMatchObject({ table: "tracks", op: "update", payload: { file_path: NEW } });
    expect(del.mock.calls).toEqual([[OLD]]);
  });

  it("копия отличается — базу и оригинал не трогает", async () => {
    serve("soun?");
    const d = updated([{ id: "t1" }]);
    await expect(movePublicAudio(d.client as never, file)).rejects.toThrow("не совпала");
    expect(d.calls).toEqual([]);
    expect(del).not.toHaveBeenCalled();
  });

  it("ссылка в базе не обновилась или файл ничей — оригинал остаётся", async () => {
    serve("sound");
    await expect(movePublicAudio(updated([]).client as never, file)).rejects.toThrow("оригинал на месте");
    await expect(movePublicAudio(updated([]).client as never, { ...file, track: null })).rejects.toThrow("не привязан");
    expect(del).not.toHaveBeenCalled();
  });
});
