import { beforeEach, describe, expect, it, vi } from "vitest";

const issueSignedToken = vi.fn(async (_o: unknown) => ({ clientSigningToken: "c", delegationToken: "d" }));
const presignUrl = vi.fn(async (_t: unknown, o: { pathname: string }) => ({ presignedUrl: `https://signed/${o.pathname}` }));
vi.mock("@vercel/blob", () => ({ issueSignedToken: (o: unknown) => issueSignedToken(o), presignUrl: (t: unknown, o: { pathname: string }) => presignUrl(t, o) }));

import { readableAudioUrl, withListenPaths } from "../lib/server/private-audio";
import { verifyAdminDownloadUrl } from "../lib/admin-download-token";
import { isAllowedStorageUrl, isReleaseFileUrl } from "../lib/storage-url-allowlist";
import type { ReleaseTrackRow } from "../repositories/releases.repo";

const REL = "11111111-1111-4111-8111-111111111111";
const PRIVATE = `https://abc.private.blob.vercel-storage.com/7/${REL}/tracks/0.wav`;
const PUBLIC = `https://abc.public.blob.vercel-storage.com/7/${REL}/tracks/0.wav`;
const track = (file_path: string) => ({ release_id: REL, index: 0, title: "T", explicit: false, file_path }) as ReleaseTrackRow;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("TELEGRAM_BOT_TOKEN", "test");
  vi.stubEnv("AUDIO_BLOB_READ_WRITE_TOKEN", "rw");
});

describe("приватные WAV", () => {
  it("публичный адрес не меняется и подпись не запрашивает", async () => {
    expect(await readableAudioUrl(PUBLIC)).toBe(PUBLIC);
    expect(issueSignedToken).not.toHaveBeenCalled();
  });

  it("приватный читается только по временной ссылке на этот файл", async () => {
    expect(await readableAudioUrl(PRIVATE)).toBe(`https://signed/7/${REL}/tracks/0.wav`);
    expect(issueSignedToken).toHaveBeenCalledWith(
      expect.objectContaining({ token: "rw", pathname: `7/${REL}/tracks/0.wav`, operations: ["get"] })
    );
  });

  it("админка получает подписанный путь, стабильный между опросами", () => {
    const now = Date.UTC(2026, 11, 22, 7, 0);
    const [a] = withListenPaths([track(PRIVATE)], now);
    const [b] = withListenPaths([track(PRIVATE)], now + 60_000);
    expect(a.file_path).toBe(b.file_path);
    expect(verifyAdminDownloadUrl(`http://x${a.file_path}`, now)).toBe(true);
    expect(verifyAdminDownloadUrl(`http://x${a.file_path!.replace("trackIndex=0", "trackIndex=1")}`, now)).toBe(false);
    expect(withListenPaths([track(PUBLIC)], now)[0].file_path).toBe(PUBLIC);
  });

  it("адрес из приватного хранилища принимается только из папки своего релиза", () => {
    expect(isAllowedStorageUrl(PRIVATE)).toBe(true);
    expect(isReleaseFileUrl(PRIVATE, { user_id: 7 }, REL)).toBe(true);
    expect(isReleaseFileUrl(PRIVATE, { user_id: 8 }, REL)).toBe(false);
    expect(isAllowedStorageUrl("https://evil.com/x.private.blob.vercel-storage.com")).toBe(false);
  });
});
