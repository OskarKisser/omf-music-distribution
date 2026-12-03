import { describe, it, expect } from "vitest";
import {
  buildPromoOrderJson,
  formatMinSec,
  isPromoUploadPathname,
  isValidTagDate,
  parseMinSec,
  promoOrderPrice,
  promoOrderProblems,
  promoTagText,
  promoUploadPathname,
  snippetError,
  type PromoOrderRow
} from "@/lib/promo/order";
import { readImageSize } from "@/lib/promo/image-size";

function order(over: Partial<PromoOrderRow> = {}): PromoOrderRow {
  return {
    id: 123,
    status: "draft",
    telegram_id: "555",
    telegram_username: "arete",
    user_uuid: null,
    style: "story",
    mood: "lyrical",
    artist: "Areté",
    title: "против нас",
    tag_kind: "out_now",
    tag_date: null,
    artist_below: true,
    comment: "",
    cover_url: "https://x.public.blob.vercel-storage.com/promo/123/cover-abc.jpg",
    cover_mime: "image/jpeg",
    cover_width: 3000,
    cover_height: 3000,
    track_url: "https://x.public.blob.vercel-storage.com/promo/123/track-abc.wav",
    track_mime: "audio/wav",
    track_duration_sec: "180.5",
    ...over
  };
}

const SNIPPETS = [
  { idx: 1, start_sec: 88, end_sec: 104 },
  { idx: 0, start_sec: 51, end_sec: 67 }
];

describe("м:сс", () => {
  it("парсит и форматирует", () => {
    expect(parseMinSec("0:51")).toBe(51);
    expect(parseMinSec(" 1:07 ")).toBe(67);
    expect(parseMinSec("12:00")).toBe(720);
    expect(formatMinSec(67)).toBe("1:07");
    expect(formatMinSec(0)).toBe("0:00");
  });
  it("отклоняет неверный формат", () => {
    for (const bad of ["1:7", "1:60", "67", "a:bc", "", "1:07:00"]) expect(parseMinSec(bad)).toBeNull();
  });
});

describe("snippetError", () => {
  it("принимает 10–30 сек в пределах трека", () => {
    expect(snippetError({ startSec: 51, endSec: 67 }, 180)).toBeNull();
    expect(snippetError({ startSec: 0, endSec: 10 }, null)).toBeNull();
    expect(snippetError({ startSec: 150, endSec: 180 }, 180.9)).toBeNull();
  });
  it("ловит каждое нарушение", () => {
    expect(snippetError({ startSec: 60, endSec: 60 }, 180)).toMatch(/позже начала/);
    expect(snippetError({ startSec: 60, endSec: 69 }, 180)).toMatch(/короче/);
    expect(snippetError({ startSec: 60, endSec: 91 }, 180)).toMatch(/длиннее/);
    expect(snippetError({ startSec: 170, endSec: 181 }, 180.9)).toMatch(/окончания трека \(3:00\)/);
  });
});

describe("подпись", () => {
  it("даты ДД.ММ", () => {
    expect(isValidTagDate("12.12")).toBe(true);
    expect(isValidTagDate("01.01")).toBe(true);
    expect(isValidTagDate("32.01")).toBe(false);
    expect(isValidTagDate("12.13")).toBe(false);
    expect(isValidTagDate("1.12")).toBe(false);
  });
  it("текст тега", () => {
    expect(promoTagText("out_now", null)).toBe("OUT NOW");
    expect(promoTagText("date", "12.12")).toBe("OUT 12.12");
    expect(promoTagText("none", "12.12")).toBe("");
    expect(promoTagText(null, null)).toBe("");
  });
});

describe("promoOrderProblems", () => {
  it("полный заказ можно оформить", () => {
    expect(promoOrderProblems(order(), SNIPPETS)).toEqual([]);
  });
  it("перечисляет пробелы по шагам формы", () => {
    const p = promoOrderProblems(
      order({ style: null, cover_url: null, artist: "  ", tag_kind: "date", tag_date: null, artist_below: null }),
      []
    );
    expect(p).toEqual([
      "Выберите стиль.",
      "Загрузите обложку.",
      "Укажите ник артиста.",
      "Укажите дату релиза в формате ДД.ММ.",
      "Выберите порядок ника и названия.",
      "Добавьте хотя бы один отрезок."
    ]);
  });
  it("обложка не квадрат или мала", () => {
    expect(promoOrderProblems(order({ cover_width: 3000, cover_height: 2999 }), SNIPPETS)[0]).toMatch(/квадратной/);
    expect(promoOrderProblems(order({ cover_width: 1400, cover_height: 1400 }), SNIPPETS)[0]).toMatch(/1500/);
  });
  it("отрезок за концом трека", () => {
    const p = promoOrderProblems(order({ track_duration_sec: 100 }), SNIPPETS);
    expect(p).toEqual(["Отрезок 2: Конец позже окончания трека (1:40)."]);
  });
});

describe("order.json", () => {
  it("совпадает с форматом для скрипта, тексты как ввёл клиент", () => {
    expect(buildPromoOrderJson(order(), SNIPPETS)).toEqual({
      order_id: 123,
      style: "story",
      mood: "lyrical",
      artist: "Areté",
      title: "против нас",
      tag: "OUT NOW",
      artist_below: true,
      snippets: [
        { start: "0:51", end: "1:07" },
        { start: "1:28", end: "1:44" }
      ],
      comment: "",
      cover_file: "cover.jpg",
      track_file: "track.wav",
      telegram_user: { id: 555, username: "arete" }
    });
  });
  it("png + mp3, дата, без Telegram", () => {
    const j = buildPromoOrderJson(
      order({
        cover_mime: "image/png",
        track_mime: "audio/mpeg",
        tag_kind: "date",
        tag_date: "05.01",
        artist_below: false,
        telegram_id: null,
        telegram_username: null,
        artist: "  MiXeD Case "
      }),
      SNIPPETS
    );
    expect(j.cover_file).toBe("cover.png");
    expect(j.track_file).toBe("track.mp3");
    expect(j.tag).toBe("OUT 05.01");
    expect(j.artist_below).toBe(false);
    expect(j.artist).toBe("  MiXeD Case ");
    expect(j.telegram_user).toEqual({ id: 0, username: "" });
  });
});

describe("пути файлов", () => {
  it("путь заказа и суффикс Blob", () => {
    expect(promoUploadPathname(7, "cover", "jpg")).toBe("promo/7/cover.jpg");
    expect(isPromoUploadPathname("promo/7/cover-Ab12Cd.jpg", 7, "cover")).toBe(true);
    expect(isPromoUploadPathname("promo/7/track-Ab12Cd.wav", 7, "track")).toBe(true);
    expect(isPromoUploadPathname("promo/70/cover-Ab12Cd.jpg", 7, "cover")).toBe(false);
    expect(isPromoUploadPathname("promo/7/track-Ab12Cd.wav", 7, "cover")).toBe(false);
    expect(isPromoUploadPathname("releases/7/cover.jpg", 7, "cover")).toBe(false);
  });
});

describe("цена", () => {
  it("за ролик и за заказ", () => {
    expect(promoOrderPrice(1500, "per_video", 3)).toBe(4500);
    expect(promoOrderPrice(1500, "per_order", 3)).toBe(1500);
  });
});

describe("readImageSize", () => {
  it("PNG", () => {
    const b = new Uint8Array(24);
    b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const dv = new DataView(b.buffer);
    dv.setUint32(16, 3000);
    dv.setUint32(20, 2999);
    expect(readImageSize(b)).toEqual({ width: 3000, height: 2999 });
  });
  it("JPEG с APP0 перед SOF0", () => {
    const app0 = [0xff, 0xe0, 0x00, 0x10, ...new Array(14).fill(0)];
    const sof0 = [0xff, 0xc0, 0x00, 0x11, 0x08, 0x0b, 0xb8, 0x05, 0xdc, 0x03];
    const b = new Uint8Array([0xff, 0xd8, ...app0, ...sof0, ...new Array(10).fill(0)]);
    expect(readImageSize(b)).toEqual({ width: 1500, height: 3000 });
  });
  it("не картинка", () => {
    expect(readImageSize(new Uint8Array([1, 2, 3, 4, 5]))).toBeNull();
  });
});
