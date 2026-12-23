import { beforeEach, describe, expect, it, vi } from "vitest";

const uploadReleaseTrackAudio = vi.fn();
const addReleaseTrack = vi.fn(async (_p: Record<string, unknown>) => {});
vi.mock("../repositories/releases.repo", () => ({
  uploadReleaseTrackAudio: (p: unknown) => uploadReleaseTrackAudio(p),
  addReleaseTrack: (p: Record<string, unknown>) => addReleaseTrack(p)
}));
vi.mock("../lib/wake-lock", () => ({ requestScreenWakeLock: async () => null, releaseWakeLock: () => {} }));
vi.mock("sonner", () => ({ toast: { error: () => {} } }));
vi.mock("../features/release/createRelease/actions/draft", () => ({
  ensureDraftRelease: async () => null,
  postDraftUploadState: async () => {},
  saveDraftAction: async () => ({ ok: true })
}));
vi.mock("../features/release/createRelease/actions/resume", () => ({
  persistCombinedReleaseLyricsFromStore: async () => {}
}));
vi.mock("../features/release/createRelease/actions/session", () => ({
  SUPABASE_DB_OP_TIMEOUT_MS: 1000,
  initUserContextInStore: () => {},
  parseStoreUserId: (v: string) => Number(v),
  syncWebUserIntoStore: async () => {},
  verifyStoredReleaseExistsOrClearReleaseId: async () => {}
}));

import { uploadTracksForDraftStep } from "../features/release/createRelease/actions/upload";
import { useCreateReleaseDraftStore } from "../features/release/createRelease/store";

const url = (slot: number) => `https://s.public.blob.vercel-storage.com/7/rel/tracks/${slot}.wav`;
const track = (title: string) => ({ title, explicit: false, lyrics: "", featuringArtistNames: [] });
const wav = (name: string) => new File(["x"], name);

beforeEach(() => {
  vi.clearAllMocks();
  uploadReleaseTrackAudio.mockImplementation(async (p: { trackIndex: number }) => url(p.trackIndex));
  useCreateReleaseDraftStore.setState({
    userId: "7",
    releaseId: "rel",
    tracks: [track("A"), track("B"), track("C")],
    trackFiles: [wav("a.wav"), wav("b.wav"), wav("c.wav")],
    trackFilesMeta: [null, null, null],
    trackAudioUrlsFromDb: [null, null, null]
  });
});

const run = () => uploadTracksForDraftStep({ onTrackProgress: () => {} });
const slots = () => uploadReleaseTrackAudio.mock.calls.map(([p]) => (p as { trackIndex: number }).trackIndex);

describe("обрыв загрузки треков", () => {
  it("загруженный трек остаётся, повтор догружает только недостающие", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    uploadReleaseTrackAudio.mockImplementationOnce(async () => url(0)).mockRejectedValueOnce(new Error("Failed to fetch"));
    expect(await run()).toBe(false);
    expect(useCreateReleaseDraftStore.getState().trackAudioUrlsFromDb).toEqual([url(0), null, null]);
    expect(useCreateReleaseDraftStore.getState().releaseId).toBe("rel");

    uploadReleaseTrackAudio.mockClear();
    expect(await run()).toBe(true);
    expect(slots()).toEqual([1, 2]);
  });

  it("после удаления среднего трека файлы остаются у своих треков, новый не затирает чужой", async () => {
    expect(await run()).toBe(true);
    const s = useCreateReleaseDraftStore.getState();
    s.removeTrackAt(1);
    s.setTracks([track("A"), track("C"), track("D")]);
    s.setTrackFile(2, wav("d.wav"));
    uploadReleaseTrackAudio.mockClear();
    addReleaseTrack.mockClear();

    expect(await run()).toBe(true);
    expect(slots()).toEqual([1]);
    expect(addReleaseTrack.mock.calls.map(([p]) => [p.title, p.audioUrl])).toEqual([
      ["A", url(0)],
      ["C", url(2)],
      ["D", url(1)]
    ]);
  });

  it("без файла в этой сессии хватает уже загруженного аудио", async () => {
    useCreateReleaseDraftStore.setState({ trackFiles: [null, null, null], trackAudioUrlsFromDb: [url(0), url(1), url(2)] });
    expect(await run()).toBe(true);
    expect(uploadReleaseTrackAudio).not.toHaveBeenCalled();
  });
});
