# Telegram Release Uploader Mini App

Next.js Telegram Mini App for sending music releases to distribution.

**Подробный обзор архитектуры и экранов:** [docs/PROJECT_OVERVIEW.md](docs/PROJECT_OVERVIEW.md).

## Stack

- Next.js (App Router)
- React 18
- TailwindCSS
- Framer Motion
- Supabase (database + storage)
- Zustand, react-hook-form, zod

## Getting started

1. Install dependencies:

```bash
npm install
```

2. Configure environment:

- Copy `.env.local.example` to `.env.local`
- Set `NEXT_PUBLIC_APP_URL` to your deployed origin (used for Open Graph `metadataBase` and link previews).
- Fill `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- For admin UI and bot notifications: `ADMIN_TELEGRAM_ID`, `TELEGRAM_BOT_TOKEN`, `ADMIN_CHAT_ID`
- For **release status webhooks** (Supabase `pg_net` → Next.js): `SUPABASE_WEBHOOK_SECRET` — must match the value you set in the SQL trigger headers (see migration [supabase/migrations/20260322120000_release_status_webhook.sql](supabase/migrations/20260322120000_release_status_webhook.sql)). Do not commit real values.
- Never commit real secrets to git history or template files.

3. In Supabase:

**Storage buckets** (public URLs используются в приложении):

- `audio` — WAV-файлы (сингл или треки альбома/EP)
- `artwork` — обложки JPG/PNG

Структура путей задаётся в коде: `lib/storagePaths.ts` (формат `{userId}/{releaseId}/...`).

**Таблицы** (минимум для работы клиента в `repositories/releases.repo.ts` и страниц):

- `releases` — основная запись релиза, в т.ч.:
  - `id` uuid primary key
  - `user_id` bigint (Telegram user id)
  - `client_request_id` uuid unique (идемпотентный upsert при создании черновика)
  - `artist_name`, `track_name`, `release_type` (`single` | `ep` | `album`), `genre`, `release_date`, `explicit`
  - `audio_url`, `artwork_url` text (nullable)
  - `status` text: `draft` | `processing` | `ready` | `failed`
  - `error_message` text (nullable)
  - опционально: `isrc`, `authors`, `splits`
  - `created_at` timestamptz default now()

- `tracks` — треки для EP/альбома (миграция [supabase/migrations/20260330120000_tracks_table.sql](supabase/migrations/20260330120000_tracks_table.sql)):
  - `id` uuid, `release_id` uuid references `releases`, `user_id` bigint (Telegram)
  - `title`, `file_path` (публичный URL WAV), `index` int, `explicit` bool
  - уникальность по `(release_id, index)`

- `release_logs` — журнал этапов:
  - `release_id`, `stage`, `status`, `error_message`

**Обратная связь (опционально):** миграция [supabase/migrations/20260324120000_feedback.sql](supabase/migrations/20260324120000_feedback.sql) — таблица `feedback`; запись идёт через `/api/feedback`.

**Postgres / `finalize_release`:** каноническая функция — `RETURNS SETOF public.releases`, переход `draft` \| `pending` → `processing`, лог в `release_logs`. Исторически: [20250320120000_finalize_release_transaction.sql](supabase/migrations/20250320120000_finalize_release_transaction.sql), затем `pending` в [20260325120000_release_pending_admin_notes.sql](supabase/migrations/20260325120000_release_pending_admin_notes.sql). **Прод и любые ручные правки:** примените [20260418210000_finalize_release_setof_canonical.sql](supabase/migrations/20260418210000_finalize_release_setof_canonical.sql) — `DROP` + `CREATE` (заменяет кастомный `RETURNS jsonb`). Если RPC недоступна, клиент использует фолбэк в [repositories/releases.repo.ts](repositories/releases.repo.ts).

4. Run dev server:

```bash
npm run dev
```

5. Перед продакшен-деплоем:

```bash
npm run lint && npm run typecheck && npm run build
```

### E2E test profiles and deploy gate

- `npm run test:e2e:smoke` - fast smoke subset (`@smoke`).
- `npm run test:e2e:regression` - full regression suite (`@regression`).
- `npm run test:e2e:full-submit` - mocked submit pipeline (`@full-submit`).
- `npm run test:e2e:pre-release` - recommended release gate (`@smoke` + `@full-submit`).
- `npm run test:gate` - lint + typecheck + unit + pre-release E2E gate.
- `npm run deploy:preview` / `npm run deploy:prod` - always run `test:gate` before `vercel` deploy.

Hook the dev or production URL as a Telegram WebApp URL in your bot, so that Telegram passes the user id which is stored with each release (`user_id`).

## API routes (Server-Side Validation)

Защищённые обработчики оборачиваются в [`lib/api/with-telegram-auth.ts`](lib/api/with-telegram-auth.ts): проверка подписи Telegram Web App `initData` через `TELEGRAM_BOT_TOKEN` ([`lib/telegram-init-data.server.ts`](lib/telegram-init-data.server.ts)), по умолчанию отклоняется `auth_date` старше 24 часов.

- **Источник initData на сервере:** заголовок `X-Telegram-Init-Data` (сырой query-string, как в `Telegram.WebApp.initData`) или cookie `tg_init_data` (задаётся в [`lib/telegram.ts`](lib/telegram.ts) после `initTelegramWebApp()`).
- **Вызов из браузера:** при `fetch("/api/...")` укажите `credentials: "same-origin"` (или `"include"`), чтобы cookie дошла до API.
- Без валидного `initData` и токена бота ответ: **401** `{ "ok": false, "error": "Unauthorized" }`.
- **Локальная разработка без Telegram:** в `next dev` по умолчанию клиент шлёт `X-Dev-Telegram-User-Id`, а API принимает его без `initData`. Чтобы отключить и требовать WebApp: `NEXT_PUBLIC_ALLOW_DEV_API_AUTH=false` и `ALLOW_DEV_API_AUTH=false` в `.env.local`. В production (`next start` / Vercel) обход неактивен.

Пример: [`app/api/notify-admin/route.ts`](app/api/notify-admin/route.ts) — `POST` защищён через `withTelegramAuth`.

### Webhook: смена статуса релиза (Supabase → Next, без Telegram)

- **Route:** [`app/api/webhooks/release-status-change/route.ts`](app/api/webhooks/release-status-change/route.ts) — `POST`, отвечает **200** (ACK для Supabase / триггеров). **Сообщения в Telegram из этого маршрута не отправляются** — текст «отправлен на модерацию» уходит только из [`finalize-submit`](app/api/releases/finalize-submit/route.ts).
- Проверка секрета: только если в Vercel **`WEBHOOK_REQUIRE_SECRET=true`**. Заголовки: **`x-supabase-signature`**, **`x-supabase-webhook-secret`**, **`Authorization: Bearer …`** = **`SUPABASE_WEBHOOK_SECRET`**; при необходимости HMAC-SHA256 тела. Отладка: `SKIP_WEBHOOK_SECRET_VERIFY=true` или `WEBHOOK_DISABLE_SECRET_CHECK=true`.
- **Триггер БД / Database Webhooks:** см. миграции с `pg_net`; URL и секрет должны совпадать с деплоем.
- **Production:** в проекте Vercel задайте **`WEBHOOK_REQUIRE_SECRET=true`** и тот же **`SUPABASE_WEBHOOK_SECRET`**, что в `notify_release_status_webhook` (заголовок `x-supabase-webhook-secret`). Затем проверьте вызов: `npm run verify:webhook` (нужны `NEXT_PUBLIC_APP_URL` или `WEBHOOK_BASE_URL` и `SUPABASE_WEBHOOK_SECRET` в окружении, например `node --env-file=.env.local`). Ожидается HTTP 200 и `{ "ok": true, ... }`.
- **Проверка строки релиза в Supabase после E2E:** `RELEASE_ID=<uuid> npm run verify:release-db` (с теми же переменными Supabase, что в `.env.local`).

## Security incident checklist (secrets)

If any key was exposed in repository history, rotate immediately:

1. Rotate `SUPABASE_SERVICE_ROLE_KEY` in Supabase dashboard.
2. Regenerate `TELEGRAM_BOT_TOKEN` via BotFather.
3. Update `ADMIN_CHAT_ID` and bot permissions if needed.
4. Replace leaked values in all examples/templates (`.env.local.example`) with placeholders.
5. Invalidate old deployments and redeploy with rotated secrets.
6. Verify:
   - `/api/notify-admin` works with the new token.
   - Supabase writes/uploads work with new service role key.
7. If `SUPABASE_WEBHOOK_SECRET` was exposed: generate a new secret, update Next.js env and the SQL trigger (`notify_release_status_webhook` header / `webhook_secret` variable), then redeploy.

## Required server-side follow-up

Frontend guardrails are not a security boundary. To complete hardening:

1. ~~Server-side Telegram `initData` verification on protected API routes~~ — реализовано через `withTelegramAuth` (см. выше); для страниц/админки по-прежнему нужны отдельные меры.
2. Middleware/API enforcement for admin access.
3. Rate limit for `/api/notify-admin` and other sensitive routes.
4. Supabase RLS policies for release read/write separation.
