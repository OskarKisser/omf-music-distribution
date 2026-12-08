/**
 * Аудит 2026-12-08: smoke и нагрузка API. ТОЛЬКО локально или staging — не на проде.
 * Запуск: k6 run -e BASE=http://localhost:3120 -e BOT_TOKEN=0:e2e-placeholder -e PROFILE=smoke load/k6-audit.js
 * BOT_TOKEN — токен того стенда, на который идёт нагрузка (для локального — заглушка), initData подписывается здесь.
 */
import http from "k6/http";
import crypto from "k6/crypto";
import { check } from "k6";

const BASE = __ENV.BASE || "http://localhost:3120";
if (/vercel\.app|omf|https:\/\//i.test(BASE) && !__ENV.I_KNOW_THIS_IS_NOT_PROD) {
  throw new Error("Похоже на прод — k6 гоняем только локально/на staging");
}
const BOT_TOKEN = __ENV.BOT_TOKEN || "0:e2e-placeholder";
const PROFILE = __ENV.PROFILE || "smoke";

export const options =
  PROFILE === "smoke"
    ? { vus: 1, duration: "30s", thresholds: { http_req_failed: ["rate<0.5"] } }
    : {
        // Подметрики по эндпоинтам — чтобы в --summary-export были p50/p95 каждого запроса.
        thresholds: Object.fromEntries(
          ["health", "page_library", "releases_my_noauth", "releases_my_badhash", "releases_my_auth"].map((n) => [
            `http_req_duration{name:${n}}`,
            ["p(95)<600000"]
          ])
        ),
        stages: [
          { duration: "20s", target: 5 },
          { duration: "40s", target: 20 },
          { duration: "40s", target: 50 },
          { duration: "20s", target: 0 }
        ]
      };

function initData(userId) {
  const user = JSON.stringify({ id: userId, first_name: "Load", username: `load${userId}` });
  const fields = { auth_date: String(Math.floor(Date.now() / 1000)), query_id: "AAk6", user };
  const dcs = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join("\n");
  const secret = crypto.hmac("sha256", "WebAppData", BOT_TOKEN, "binary");
  const hash = crypto.hmac("sha256", secret, dcs, "hex");
  return Object.keys(fields).map((k) => `${k}=${encodeURIComponent(fields[k])}`).join("&") + `&hash=${hash}`;
}

export default function auditScenario() {
  const uid = 100000 + __VU;
  const auth = { headers: { "X-Telegram-Init-Data": initData(uid) }, tags: { name: "releases_my_auth" } };

  const h = http.get(`${BASE}/api/health`, { tags: { name: "health" } });
  check(h, { "health 200": (r) => r.status === 200 });

  const unauth = http.get(`${BASE}/api/releases/my`, { tags: { name: "releases_my_noauth" } });
  check(unauth, { "без initData → 401": (r) => r.status === 401 });

  const my = http.get(`${BASE}/api/releases/my`, auth);
  check(my, { "с initData → не 401": (r) => r.status !== 401 });

  const bad = http.get(`${BASE}/api/releases/my`, { headers: { "X-Telegram-Init-Data": initData(uid).replace(/hash=.{4}/, "hash=0000") }, tags: { name: "releases_my_badhash" } });
  check(bad, { "подделанный hash → 401": (r) => r.status === 401 });

  const page = http.get(`${BASE}/library`, { tags: { name: "page_library" } });
  check(page, { "страница 200": (r) => r.status === 200 });
}
