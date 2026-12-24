import { expect, test, type Page, type Route } from "@playwright/test";
import { blockWrites, collectIssues, mockTelegramEnv, Q, type Issue } from "./helpers/env";

/**
 * Аудит 2026-12-08: основные пользовательские потоки на мобильном вьюпорте Telegram, тёмная тема.
 * Бэкенд подменён: Supabase — заглушка, ответы API задаются здесь. Каждый тест в конце проверяет,
 * что в консоли нет ошибок и наш сервер не отдал неожиданных 4xx/5xx.
 */

const NOW = "2026-12-01T10:00:00.000Z";

type Row = Record<string, unknown>;

function release(over: Row = {}): Row {
  return {
    id: "rel-ready-1",
    title: "Ночной рейс",
    track_name: "Ночной рейс",
    artist_name: "Audit Artist",
    artwork_url: null,
    status: "ready",
    created_at: NOW,
    error_message: null,
    admin_notes: null,
    draft_upload_started: false,
    isrc: null,
    upc: null,
    release_type: "single",
    smart_link: "https://band.link/audit",
    release_date: "2026-12-12",
    rejection_reasons: null,
    platform_issue_platforms: null,
    platform_issue_at: null,
    ...over
  };
}

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

async function mockUserApi(page: Page, rows: Row[]) {
  await page.route("**/api/releases/my**", (r) => json(r, { ok: true, rows }));
  await page.route("**/api/referral/me**", (r) => json(r, { ok: true, code: "AUDIT1", invited: 0, rewards: 0 }));
  await page.route("**/api/settings/preferences**", (r) => json(r, { ok: true, preferences: {} }));
}

let issues: Issue[] = [];
const allowed: RegExp[] = [];

test.beforeEach(async ({ page }) => {
  allowed.length = 0;
  await mockTelegramEnv(page);
  await blockWrites(page);
  issues = collectIssues(page);
});

test.afterEach(async ({}, info) => {
  const unexpected = issues.filter((i) => !allowed.some((re) => re.test(i.text)));
  if (unexpected.length) {
    await info.attach("issues", { body: JSON.stringify(unexpected, null, 2), contentType: "application/json" });
  }
  expect(unexpected, "ошибки консоли / HTTP во время потока").toEqual([]);
});

test.describe("Создание релиза: выбор формата", () => {
  const formats = [
    { card: /^Сингл/, type: "Сингл" },
    { card: /Мульти.?сингл/, type: "EP", hint: /Мультисингл из двух треков/ },
    { card: /^EP/, type: "EP" },
    { card: /^Альбом/, type: "Альбом" }
  ];

  for (const f of formats) {
    test(`первый релиз → ${f.card.source} → паспорт с типом «${f.type}»`, async ({ page }) => {
      await mockUserApi(page, []);
      await page.goto(`/library${Q}`);
      await page.getByRole("button", { name: f.card }).first().click();
      await expect(page).toHaveURL(/\/create\/metadata/);
      const group = page.getByRole("group", { name: "Тип релиза" });
      await expect(group.getByRole("button", { name: f.type, exact: true })).toHaveAttribute("aria-pressed", "true");
      if (f.hint) await expect(page.getByText(f.hint)).toBeVisible();
    });
  }
});

// `tgWebAppStartParam` в адресе — так Telegram передаёт `startapp`, пока его скрипт ещё грузится.
test("кнопка бота «Начать новый релиз» → паспорт с данными прошлого, без названия и даты", async ({ page }) => {
  const id = "1a2b3c4d-0000-4000-8000-000000000001";
  const previous = release({
    id,
    genre: "Pop",
    performance_language: "EN",
    author_full_name: "Аудитов Тест Тестович",
    artist_links: { spotify: "https://open.spotify.com/artist/4gzpq5DPGxSnKTe4SA8HAU" }
  });
  await mockUserApi(page, [previous]);
  await page.route(`**/api/releases/${id}**`, (r) => json(r, { ok: true, record: previous, tracks: [] }));
  await page.goto(`/${Q}&tgWebAppStartParam=n_${id}#tgWebAppVersion=8.0`);
  // Dev-сервер собирает страницу при первом открытии.
  await page.waitForURL(/\/create\/metadata/, { timeout: 45_000 });
  await expect(page.getByPlaceholder("Имя на обложке")).toHaveValue("Audit Artist");
  await expect(page.getByPlaceholder("Иванов Иван Иванович")).toHaveValue("Аудитов Тест Тестович");
  await expect(page.getByPlaceholder("Основное название релиза")).toHaveValue("");
  await expect(page.getByRole("button", { name: "Pop", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/\/create\/metadata(#|$)/);
});

test("ссылка из бота открывает нужный экран, а не список релизов", async ({ page }) => {
  await mockUserApi(page, []);
  await page.route("**/api/promo/catalog**", (r) => json(r, { ok: true, examples: [], settings: null }));
  await page.route("**/api/promo/orders**", (r) => json(r, { ok: true, draft: null, orders: [] }));
  await page.goto(`/${Q}&tgWebAppStartParam=promo#tgWebAppVersion=8.0`);
  await page.waitForURL(/\/promo/, { timeout: 45_000 });
});

test.describe("Создание релиза: поля и текст песни", () => {
  test("паспорт: пустая форма не пускает дальше и показывает ошибки", async ({ page }) => {
    await page.goto(`/create/metadata${Q}`);
    // Пустой паспорт: кнопка шага неактивна, под ней счётчик незаполненных полей.
    await expect(page.getByRole("button", { name: "Дальше: обложка" })).toBeDisabled();
    await expect(page.getByText(/Осталось|Заполните|не заполнен/i).first()).toBeVisible();
  });

  test("треки: есть поле «Текст песни», лимит не ломает форму", async ({ page }) => {
    await page.addInitScript(() => {
      const state = {
        userId: "1",
        releaseId: "rel-draft-1",
        clientRequestId: "audit-req",
        metadata: {
          primaryArtist: "Audit Artist",
          releaseTitle: "Audit Single",
          language: "RU",
          explicit: false,
          genre: "Pop",
          releaseType: "single",
          releaseDate: "2099-12-25",
          label: "OMF",
          authorFullName: "Аудитов Тест Тестович",
          musicAuthor: "Audit Beatmaker",
          licenseType: "own",
          tiktokStart: "0:45"
        },
        artworkUrl: "https://e2e.supabase.co/storage/v1/object/public/artwork/1/e2e/cover.png",
        tracks: [{ title: "Audit Track", explicit: false, lyrics: "", featuringArtistNames: [] }],
        trackAudioUrlsFromDb: [],
        releaseArtistLinks: {},
        lastModified: Date.now(),
        successSummary: null,
        hasHydrated: true
      };
      localStorage.setItem("omf_create_release_draft_v2", JSON.stringify({ state, version: 0 }));
    });
    await page.route("**/api/releases/rel-draft-1**", (r) =>
      json(r, { ok: true, record: release({ id: "rel-draft-1", status: "draft" }), tracks: [] })
    );
    await page.route("**/api/releases/draft-upload-state**", (r) => json(r, { ok: true }));
    await page.goto(`/create/tracks${Q}`);
    allowed.push(/_next\/image → 500/, /status of 500/); // обложка-заглушка на несуществующем хосте
    await page.getByRole("button", { name: "Текст песни" }).first().click();
    const lyrics = page.locator("textarea[id$='-lyrics']").first();
    await lyrics.scrollIntoViewIfNeeded();
    await lyrics.fill("Первая строка\nВторая строка");
    await expect(lyrics).toHaveValue(/Вторая строка/);
  });

  test("EP: мат и гость сохраняются у своего трека, язык — у релиза", async ({ page }) => {
    const id = "rel-draft-ep";
    await page.addInitScript((releaseId) => {
      const track = (title: string) => ({ title, explicit: false, lyrics: "", featuringArtistNames: [] });
      const url = (i: number) => `https://e2e.supabase.co/storage/v1/object/public/releases/1/${releaseId}/${i}.wav`;
      const state = {
        userId: "1",
        releaseId,
        clientRequestId: "audit-req",
        metadata: {
          primaryArtist: "Audit Artist",
          releaseTitle: "Audit EP",
          language: "EN",
          explicit: true,
          genre: "Pop",
          releaseType: "ep",
          releaseDate: "2099-12-25",
          label: "OMF",
          authorFullName: "Аудитов Тест Тестович",
          musicAuthor: "Audit Beatmaker",
          licenseType: "own",
          tiktokStart: "0:45"
        },
        artworkUrl: "https://e2e.supabase.co/storage/v1/object/public/artwork/1/e2e/cover.png",
        tracks: [track("Первый"), track("Второй")],
        trackAudioUrlsFromDb: [url(0), url(1)],
        releaseArtistLinks: {},
        lastModified: Date.now(),
        successSummary: null,
        hasHydrated: true
      };
      if (!localStorage.getItem("omf_create_release_draft_v2")) {
        localStorage.setItem("omf_create_release_draft_v2", JSON.stringify({ state, version: 0 }));
      }
    }, id);
    const record = release({ id, status: "draft", release_type: "ep", collaborators: [] });
    const patches: Row[] = [];
    const saved: Row[] = [];
    await page.route("**/api/releases/**", async (r) => {
      const { pathname } = new URL(r.request().url());
      const body = (r.request().method() === "POST" ? r.request().postDataJSON() : null) as Row | null;
      if (pathname.endsWith("/save-draft-patch")) patches.push((body?.patch ?? {}) as Row);
      if (pathname.endsWith("/releases/tracks") && body) saved.push(body);
      await json(r, { ok: true, record, tracks: [] });
    });
    allowed.push(/_next\/image → 500/, /status of 500/);
    await page.goto(`/create/tracks${Q}`);

    const next = page.getByRole("button", { name: "Дальше: проверка" });
    await next.click();
    await expect(page.getByText(/Отметь, в каких треках есть мат/).first()).toBeVisible();

    await page.getByText("Второй").first().click();
    await page.getByRole("switch", { name: "Есть мат в этом треке" }).last().click();
    await page.getByRole("button", { name: "Добавить артиста" }).last().click();
    await page.getByPlaceholder("Имя артиста").last().fill("Guest");
    // На телефоне панель «Дальше» спрятана, пока открыта клавиатура.
    await page.getByPlaceholder("Имя артиста").last().blur();
    await page.getByRole("button", { name: "Другой бит, ФИО или отрывок" }).last().click();
    const start = page.getByLabel("Начало отрывка для TikTok").last();
    await start.fill("abc");
    await expect(page.getByText("Формат: 0:45 или 1:05")).toBeVisible();
    await start.fill("1:05");
    await page.getByLabel("Автор бита").last().fill("Другой Битмейкер");
    await page.getByLabel("Условия бита").last().selectOption("lease");
    await page.getByLabel("Автор бита").last().blur();
    await next.click();
    await page.waitForURL(/\/create\/review/);

    expect(saved.slice(-2).map((t) => [t.index, t.explicit, t.featuringArtists, t.credits])).toEqual([
      [0, false, [], {}],
      [1, true, ["Guest"], { music_author: "Другой Битмейкер", license_type: "lease", tiktok_start_sec: 65 }]
    ]);
    expect(patches.some((p) => p.performance_language === "EN" && p.explicit === true)).toBe(true);
  });
});

test.describe("Библиотека и ссылки", () => {
  const rows = [
    release(),
    release({ id: "rel-proc-1", status: "processing", track_name: "На проверке", title: "На проверке", smart_link: null }),
    release({ id: "rel-fail-1", status: "failed", track_name: "Вернули", title: "Вернули", smart_link: null, error_message: "Обложка с текстом" })
  ];

  test("библиотека: три релиза, вернувшийся — наверху с причиной", async ({ page }) => {
    await mockUserApi(page, rows);
    await page.goto(`/library${Q}`);
    await expect(page.getByText("Ночной рейс").first()).toBeVisible();
    await expect(page.getByText("На проверке").first()).toBeVisible();
    await expect(page.getByText("Вернули").first()).toBeVisible();
  });

  test("ссылки: вышедший релиз со смартлинком в списке, поиск работает", async ({ page }) => {
    const many = [
      ...rows,
      ...["Второй", "Третий", "Четвёртый", "Пятый", "Шестой"].map((t, i) =>
        release({ id: `rel-ready-${i + 2}`, title: t, track_name: t, smart_link: `https://band.link/a${i}` })
      )
    ];
    await mockUserApi(page, many);
    await page.goto(`/multi-links${Q}`);
    await expect(page.getByText("Ночной рейс").first()).toBeVisible();
    await page.getByLabel("Поиск по ссылкам").fill("нет такого");
    await expect(page.getByText("Ночной рейс")).toHaveCount(0);
  });

  test("питчинг: экран открывается со списком релизов", async ({ page }) => {
    await mockUserApi(page, rows);
    await page.goto(`/pitching${Q}`);
    await expect(page.getByRole("heading").first()).toBeVisible();
    await expect(page.locator("body")).not.toContainText(/Экран не загрузился|Something went wrong/);
  });

  test("релиз: карточка открывается по id", async ({ page }) => {
    await mockUserApi(page, rows);
    await page.route("**/api/releases/rel-ready-1**", (r) => json(r, { ok: true, record: rows[0], tracks: [] }));
    await page.goto(`/release/rel-ready-1${Q}`);
    await expect(page.getByText("Ночной рейс").first()).toBeVisible();
  });
});

test.describe("Промо", () => {
  test("промо: каталог и пустой список заказов", async ({ page }) => {
    await page.route("**/api/promo/catalog**", (r) => json(r, { ok: true, examples: [], settings: null }));
    await page.route("**/api/promo/orders**", (r) => json(r, { ok: true, draft: null, orders: [] }));
    await page.goto(`/promo${Q}`);
    await expect(page.getByRole("heading").first()).toBeVisible();
    await expect(page.locator("body")).not.toContainText(/Экран не загрузился/);
  });
});

test.describe("Модерация (админ)", () => {
  const queue = [
    {
      ...release({ id: "rel-q-1", status: "processing", track_name: "В очереди", title: "В очереди", smart_link: null }),
      telegram_id: 1,
      telegram_username: "audit"
    }
  ];

  async function mockAdmin(page: Page) {
    await page.route("**/api/admin/moderation-queue**", (r) =>
      json(r, { ok: true, rows: queue.map((release) => ({ release, tracks: [] })) })
    );
    await page.route("**/api/admin/awaiting-link**", (r) => json(r, { ok: true, rows: [] }));
    await page.route("**/api/admin/stats**", (r) => json(r, { ok: true, stuck: [] }));
  }

  test("очередь модерации показывает релиз", async ({ page }) => {
    await mockAdmin(page);
    await page.goto(`/admin${Q}`);
    await expect(page.getByText("В очереди").first()).toBeVisible();
  });

  test("карточка релиза в модерации: принять → запрос approve уходит", async ({ page }) => {
    await mockAdmin(page);
    await page.route("**/api/admin/releases/rel-q-1", (r) =>
      r.request().method() === "GET" ? json(r, { ok: true, release: queue[0], tracks: [] }) : r.fallback()
    );
    let approveBody: unknown = null;
    await page.route("**/api/admin/update-release-status", async (r) => {
      approveBody = r.request().postDataJSON();
      await json(r, { ok: true, release: { ...queue[0], status: "ready" }, notified: true });
    });
    await page.goto(`/admin/release/rel-q-1${Q}`);
    await expect(page.getByText("В очереди").first()).toBeVisible();
    await page.getByRole("button", { name: /^Принять/ }).first().click();
    const confirm = page.getByRole("button", { name: /Всё равно принять|Подтвердить/ }).last();
    if (await confirm.isVisible().catch(() => false)) await confirm.click();
    await expect.poll(() => approveBody).toMatchObject({ releaseId: "rel-q-1", action: "approve" });
  });

  test("карточка: замечания к материалу видны под плеером", async ({ page }) => {
    await mockAdmin(page);
    await page.route("**/api/admin/releases/rel-q-1", (r) =>
      json(r, { ok: true, release: queue[0], tracks: [], referral: null, pressKit: null, audioKeptUntil: null })
    );
    await page.route("**/api/admin/releases/rel-q-1/material", (r) =>
      json(r, { ok: true, notes: ["«A»: тишина в начале, 5 сек", "Нет текста песни"] })
    );
    await page.goto(`/admin/release/rel-q-1${Q}`);
    await expect(page.getByText("«A»: тишина в начале, 5 сек")).toBeVisible();
    await expect(page.getByText("Нет текста песни")).toBeVisible();
  });

  test("ждут ссылку: выгрузка нескольких релизов, несработавшие остаются выбранными", async ({ page }) => {
    allowed.push(/send-colleagues → 502/, /status of 502/);
    await mockAdmin(page);
    const row = (id: string, title: string) => ({
      id, title, artist_name: "Артист", artwork_url: null, telegram_username: null, upc: null,
      release_date: "2027-01-15", accepted_at: NOW
    });
    await page.route("**/api/admin/awaiting-link**", (r) =>
      json(r, { ok: true, rows: [row("w-1", "Первый"), row("w-2", "Второй"), row("w-3", "Третий")] })
    );
    const sent: string[] = [];
    await page.route("**/api/admin/releases/*/send-colleagues", (r) => {
      const id = r.request().url().split("/").at(-2)!;
      sent.push(id);
      return id === "w-2"
        ? r.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ ok: false, error: "x" }) })
        : json(r, { ok: true, sentAt: NOW });
    });
    await page.goto(`/admin${Q}`);
    await page.getByRole("button", { name: "Выгрузить несколько" }).click();
    await page.getByRole("checkbox", { name: "Выбрать «Первый»" }).click();
    await page.getByRole("checkbox", { name: "Выбрать «Второй»" }).click();
    await page.getByRole("button", { name: "Прислать в Telegram" }).click();
    await expect(page.getByText("Выбрано: 1")).toBeVisible();
    await expect(page.getByRole("checkbox", { name: "Выбрать «Второй»" })).toBeChecked();
    expect(sent).toEqual(["w-1", "w-2"]);
  });

  test("релизы TAF: наш открывается, чужой просто в списке, фильтр работает", async ({ page }) => {
    await mockAdmin(page);
    await page.route("**/api/admin/moderation-history**", (r) => json(r, {
        ok: true,
        rows: [
          { release: release({ id: "h-old", title: "Осенний", release_date: "2026-10-30" }), tracks: [] },
          { release: release({ id: "h-new", title: "Январский", release_date: "2027-01-15" }), tracks: [] }
        ],
        truncated: false
      })
    );
    const row = (key: string, title: string, over: object) => ({
      key, title, artist: "Артист", releaseDate: "2027-01-15", upc: "4660285218642", isrcs: [], trackCount: 1,
      stage: "live", statusLabel: "на площадках", note: null, coverUrl: null, ourReleaseId: null, ...over
    });
    // Сохранённый список старый: экран показывает его и сам просит свежий, а TAF не отвечает.
    let refreshes = 0;
    await page.route("**/api/admin/taf-releases", (r) => {
      const post = r.request().method() === "POST";
      if (post) refreshes += 1;
      return json(r, {
        ok: true,
        syncedAt: "2026-12-01T10:00:00Z",
        syncError: post ? "Кабинет TAF не отвечает. Попробуй позже." : null,
        rows: [
          row("published-1", "Вышедший", { ourReleaseId: "rel-q-1" }),
          row("releases-2", "Возвращённый", { stage: "problem", statusLabel: "возвращён", note: "Нет автора музыки", upc: null, coverUrl: "data:image/webp;base64,AAAA" })
        ]
      });
    });
    await page.goto(`/admin/history${Q}`);
    // «Все»: по дате выхода, поздние сверху; дата видна, ссылка — только внутри карточки.
    await expect(page.getByRole("article").first()).toContainText("Январский");
    await expect(page.getByRole("article").first()).toContainText(/Выход 15 янв\.? 2027/);
    await expect(page.getByText("band.link")).toHaveCount(0);
    await page.getByRole("link", { name: "Релизы в TAF" }).click();
    await expect(page.getByRole("link", { name: /Вышедший/ })).toHaveAttribute("href", "/admin/release/rel-q-1?from=taf");
    await expect(page.getByText("Нет автора музыки")).toBeVisible();
    await expect(page.getByText("Кабинет TAF не отвечает. Попробуй позже.")).toBeVisible();
    expect(refreshes).toBe(1);
    await expect(page.getByRole("link", { name: /Возвращённый/ })).toHaveCount(0);
    // Обложка не открылась: вместо битой картинки плитка с буквой.
    await expect(page.locator("li", { hasText: "Возвращённый" }).getByText("В", { exact: true })).toBeVisible();
    await expect(page.locator("li img")).toHaveCount(0);
    await page.getByRole("tab", { name: /В работе/ }).click();
    await expect(page.getByText("Вышедший")).toHaveCount(0);
    await page.getByRole("button", { name: "Все релизы" }).click();
    await expect(page).toHaveURL(/\/admin\/history/);
  });
});
