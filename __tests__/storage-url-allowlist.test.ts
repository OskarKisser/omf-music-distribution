import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isAllowedStorageUrl, isReleaseFileUrl } from "../lib/storage-url-allowlist";

const env = { ...process.env };

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://abc.supabase.co";
  process.env.S3_PUBLIC_BASE_URL = "https://cdn.example.com/files/";
});
afterEach(() => {
  process.env = { ...env };
});

describe("isAllowedStorageUrl", () => {
  it("пускает файлы релизов из Supabase проекта", () => {
    expect(isAllowedStorageUrl("https://abc.supabase.co/storage/v1/object/public/artwork/1/r/cover.jpg")).toBe(true);
    expect(isAllowedStorageUrl("https://abc.supabase.co/storage/v1/object/public/releases/1/r/t0.wav")).toBe(true);
  });
  it("не пускает чужие бакеты и чужие хосты с тем же путём", () => {
    expect(isAllowedStorageUrl("https://abc.supabase.co/storage/v1/object/public/secret/x")).toBe(false);
    expect(isAllowedStorageUrl("https://evil.example/storage/v1/object/public/artwork/x.jpg")).toBe(false);
  });
  it("пускает Vercel Blob и S3_PUBLIC_BASE_URL", () => {
    expect(isAllowedStorageUrl("https://xyz.public.blob.vercel-storage.com/a.wav")).toBe(true);
    expect(isAllowedStorageUrl("https://cdn.example.com/files/a.wav")).toBe(true);
    expect(isAllowedStorageUrl("https://cdn.example.com/other/a.wav")).toBe(false);
  });
  it("не пускает внутренние адреса и учётки в URL", () => {
    expect(isAllowedStorageUrl("http://169.254.169.254/latest/meta-data")).toBe(false);
    expect(isAllowedStorageUrl("http://localhost:3000/api/admin")).toBe(false);
    expect(isAllowedStorageUrl("https://u:p@abc.supabase.co/storage/v1/object/public/artwork/x")).toBe(false);
    expect(isAllowedStorageUrl("not a url")).toBe(false);
  });
});

describe("isReleaseFileUrl", () => {
  const rel = "11111111-1111-4111-8111-111111111111";
  const row = { user_id: 7, telegram_id: "7" };
  it("пускает только файлы в папке своего релиза", () => {
    expect(isReleaseFileUrl(`https://abc.supabase.co/storage/v1/object/public/artwork/7/${rel}/cover.jpg`, row, rel)).toBe(true);
    expect(isReleaseFileUrl(`https://x.public.blob.vercel-storage.com/7/${rel}/tracks/0-AbC.wav`, row, rel)).toBe(true);
    expect(isReleaseFileUrl(`https://abc.supabase.co/storage/v1/object/public/artwork/8/${rel}/cover.jpg`, row, rel)).toBe(false);
    expect(isReleaseFileUrl("https://x.public.blob.vercel-storage.com/7/other/tracks/0.wav", row, rel)).toBe(false);
    expect(isReleaseFileUrl(`https://x.public.blob.vercel-storage.com/7/${rel}/../../8/x.wav`, row, rel)).toBe(false);
  });
});
