import { defineConfig } from "@playwright/test";

/**
 * Аудит 2026-12-08: прогон пользовательских потоков на мобильном вьюпорте Telegram (390×844, тёмная тема).
 * Supabase — заглушка на 127.0.0.1:54321 (прод не трогаем), ответы API подменяет каждый тест.
 */
const PORT = Number(process.env.AUDIT_PORT ?? 3100);

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["json", { outputFile: "test-results/audit-report.json" }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    colorScheme: "dark",
    locale: "ru-RU",
    trace: "retain-on-failure",
    screenshot: "only-on-failure"
  },
  webServer: {
    command: `npx next dev -p ${PORT}`,
    // Отдельная копия репозитория (git worktree): свой .next и без .env.local — секреты в прогон не попадают.
    cwd: process.env.AUDIT_APP_DIR,
    port: PORT,
    reuseExistingServer: true,
    timeout: 180_000,
    env: {
      NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
      SUPABASE_URL: "http://127.0.0.1:54321",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "e2e-placeholder-anon-key",
      SUPABASE_SERVICE_ROLE_KEY: "e2e-placeholder-service-key",
      NEXT_PUBLIC_APP_URL: `http://localhost:${PORT}`,
      NEXT_PUBLIC_ALLOW_DEV_API_AUTH: "true",
      ALLOW_DEV_API_AUTH: "true",
      NEXT_PUBLIC_ADMIN_TELEGRAM_ID: "1",
      ADMIN_TELEGRAM_ID: "1",
      TELEGRAM_BOT_TOKEN: "0:e2e-placeholder",
      BLOB_READ_WRITE_TOKEN: "",
      OPENAI_API_KEY: "",
      GEMINI_API_KEY: "",
      VERCEL_OIDC_TOKEN: "",
      UPSTASH_REDIS_REST_URL: "",
      UPSTASH_REDIS_REST_TOKEN: "",
      KV_REST_API_URL: "",
      KV_REST_API_TOKEN: ""
    }
  }
});
