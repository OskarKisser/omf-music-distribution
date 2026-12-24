import { test } from "@playwright/test";
import { blockWrites, collectIssues, mockTelegramEnv, Q } from "./helpers/env";
import fs from "node:fs";

const PAGES = [
  "/", "/create", "/create/metadata", "/create/tracks", "/create/assets", "/create/review", "/create/success",
  "/library", "/release", "/multi-links", "/pitching", "/promo", "/promo/new", "/settings", "/requirements",
  "/dashboard", "/admin", "/admin/catalog", "/admin/history", "/admin/taf", "/admin/pitching", "/admin/promo", "/admin/promo/settings",
  "/login", "/auth/signup"
];

test("sweep: все страницы без моков данных", async ({ page }, info) => {
  test.setTimeout(600_000);
  await mockTelegramEnv(page);
  await blockWrites(page);
  const out: Record<string, { issues: string[]; api: string[] }> = {};
  for (const p of PAGES) {
    const issues = collectIssues(page);
    const api: string[] = [];
    const onReq = (r: import("@playwright/test").Request) => {
      const u = new URL(r.url());
      if (u.pathname.startsWith("/api/") || u.pathname.startsWith("/rest/")) api.push(`${r.method()} ${u.pathname}`);
    };
    page.on("request", onReq);
    await page.goto(`${p}${Q}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(3500);
    const dir = process.env.AUDIT_SHOTS ?? info.outputPath("shots");
    fs.mkdirSync(dir, { recursive: true });
    await page.screenshot({ path: `${dir}/${p === "/" ? "root" : p.slice(1).replace(/\//g, "_")}.png` });
    page.off("request", onReq);
    page.removeAllListeners("console");
    page.removeAllListeners("pageerror");
    page.removeAllListeners("response");
    out[p] = { issues: [...new Set(issues.map((i) => `${i.kind}: ${i.text}`))], api: [...new Set(api)], ...{ final: page.url().replace(/^https?:\/\/[^/]+/, "") } } as never;
  }
  fs.writeFileSync(process.env.AUDIT_SWEEP_OUT ?? info.outputPath("sweep.json"), JSON.stringify(out, null, 2));
});
