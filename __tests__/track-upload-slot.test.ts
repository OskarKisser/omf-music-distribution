import { describe, expect, it } from "vitest";
import { pickTrackUploadSlot, trackSlotFromUrl } from "../lib/track-upload-slot";

const url = (n: number) => `https://x.public.blob.vercel-storage.com/1/rel/tracks/${n}.wav`;

describe("pickTrackUploadSlot", () => {
  it("обычно номер файла равен месту трека", () => {
    expect(pickTrackUploadSlot({ index: 1, urls: [url(0), null] })).toBe(1);
  });

  it("замена файла трека пишет в свой же номер", () => {
    expect(pickTrackUploadSlot({ index: 1, urls: [url(0), url(1)] })).toBe(1);
  });

  it("после удаления трека из середины новый не перезаписывает чужой файл", () => {
    // Было [0,1,2], удалили второй: осталось [0,2], добавили новый третий.
    expect(pickTrackUploadSlot({ index: 2, urls: [url(0), url(2), null] })).toBe(1);
  });

  it("не берёт номер, в который уже идёт загрузка", () => {
    expect(pickTrackUploadSlot({ index: 1, urls: [null, null], busy: new Set([1]) })).toBe(0);
  });

  it("достаёт номер из URL и терпит посторонние адреса", () => {
    expect(trackSlotFromUrl(`${url(7)}?v=1`)).toBe(7);
    expect(trackSlotFromUrl("https://example.com/audio.wav")).toBeNull();
    expect(trackSlotFromUrl(null)).toBeNull();
  });
});
