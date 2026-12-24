import { cabinetMarker, type CabinetPayload } from "@/lib/taf-cabinet-payload";

const ORIGIN = "https://tafbusiness.com";
const API = "/api/sublabels/omf";
export const CABINET_URL = `${ORIGIN}/sublabel/omf`;

export type CabinetRelease = {
  id: number;
  title?: string | null;
  status: string;
  note_to_label?: string | null;
  primary_artists?: string[];
  has_cover?: boolean;
  tracks?: { id: number; position: number; has_audio?: boolean }[];
};

/** Ошибка с текстом, который можно показать админу. */
export class CabinetError extends Error {}

export function cabinetCredentials(): { email: string; password: string } | null {
  const email = process.env.TAF_CABINET_EMAIL?.trim();
  const password = process.env.TAF_CABINET_PASSWORD;
  return email && password ? { email, password } : null;
}

/** Кабинет временами на пару секунд отвечает 502 — ждём и повторяем. */
const RETRY_DELAYS_MS = [2_000, 5_000];

async function request(path: string, init: RequestInit, timeoutMs: number, repeatable: boolean): Promise<Response> {
  for (let attempt = 0; ; attempt += 1) {
    const res = await requestOnce(path, init, timeoutMs);
    const delay = RETRY_DELAYS_MS[attempt];
    if (!repeatable || delay === undefined || ![502, 503, 504].includes(res.status)) return res;
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
}

async function requestOnce(path: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  try {
    return await fetch(`${ORIGIN}${path}`, {
      ...init,
      // Кабинет не принимает запросы с cookie без Origin; браузер ставит его сам, сервер — нет.
      headers: { ...init.headers, Origin: ORIGIN },
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs)
    });
  } catch {
    throw new CabinetError("Кабинет TAF не отвечает. Попробуй позже.");
  }
}

async function readJson(res: Response, what: string): Promise<unknown> {
  const json: unknown = await res.json().catch(() => null);
  if (res.ok && json != null) return json;
  const detail = (json as { detail?: unknown } | null)?.detail;
  throw new CabinetError(
    `Кабинет TAF: ${what} — ${typeof detail === "string" ? detail : `ошибка ${res.status}`}`
  );
}

/** Вход под аккаунтом OMF; сессия живёт час и нигде не сохраняется. */
export async function openCabinet(credentials: { email: string; password: string }) {
  const login = await request(
    "/api/auth/login",
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(credentials) },
    20_000,
    true
  );
  await readJson(login, "вход не удался");
  const cookie = login.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  if (!cookie) throw new CabinetError("Кабинет TAF: вход изменился, сессия не получена.");

  const call = async (what: string, path: string, init: RequestInit = {}, timeoutMs = 30_000, repeatable = true) =>
    readJson(
      await request(`${API}${path}`, { ...init, headers: { ...init.headers, cookie } }, timeoutMs, repeatable),
      what
    );

  const listOf = async (what: string, path: string): Promise<CabinetRelease[]> => {
    const json = (await call(what, path)) as { releases?: CabinetRelease[] };
    if (!Array.isArray(json.releases)) throw new CabinetError("Кабинет TAF: изменился список релизов.");
    return json.releases;
  };

  const upload = (what: string, path: string, file: Blob, filename: string) => {
    const body = new FormData();
    body.append("file", file, filename);
    return call(what, path, { method: "POST", body }, 120_000);
  };

  return {
    list: () => listOf("список релизов", "/releases"),
    /** Релизы OMF, которые уже у площадок, — и отправленные до кабинета тоже. */
    published: () => listOf("вышедшие релизы", "/published"),
    /** Обложка потоком; null — обложки нет или сессия истекла. */
    async cover(kind: "published" | "releases", id: string): Promise<Response | null> {
      const path = kind === "published" ? `/published/${id}/cover` : `/releases/${id}/file?kind=cover`;
      const res = await request(`${API}${path}`, { headers: { cookie } }, 30_000, true);
      return res.ok && res.headers.get("content-type")?.startsWith("image/") ? res : null;
    },
    async createDraft(payload: CabinetPayload): Promise<CabinetRelease> {
      // Без автоповтора: 502 мог прийти уже после создания. Следующее нажатие найдёт черновик по метке.
      return (await call(
        "черновик не создан",
        "/releases",
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) },
        30_000,
        false
      )) as CabinetRelease;
    },
    uploadCover: (id: number, file: Blob, name: string) =>
      upload("обложка не загрузилась", `/releases/${id}/cover`, file, name),
    uploadAudio: (id: number, trackId: number, file: Blob, name: string) =>
      upload(`трек «${name}» не загрузился`, `/releases/${id}/tracks/${trackId}/audio`, file, name)
  };
}

const READ_SESSION_MS = 45 * 60 * 1000;
let readSession: { at: number; cabinet: ReturnType<typeof openCabinet> } | null = null;

/** Одна сессия на все чтения: иначе каждая обложка списка входила бы в кабинет заново. */
export function openCabinetForReading(
  credentials: { email: string; password: string },
  fresh = false
): ReturnType<typeof openCabinet> {
  if (!fresh && readSession && Date.now() - readSession.at < READ_SESSION_MS) return readSession.cabinet;
  const cabinet = openCabinet(credentials);
  const session = { at: Date.now(), cabinet };
  readSession = session;
  cabinet.catch(() => {
    if (readSession === session) readSession = null;
  });
  return cabinet;
}

export function findCabinetRelease(
  list: CabinetRelease[],
  releaseId: string,
  payload: CabinetPayload
): { own?: CabinetRelease; lookalike?: CabinetRelease } {
  const own = list.find((r) => r.note_to_label?.includes(cabinetMarker(releaseId)));
  if (own) return { own };
  const key = (title: unknown, artists: string[] | undefined) =>
    `${String(title ?? "").trim()}|${(artists ?? []).join(",")}`.toLowerCase();
  const wanted = key(payload.title, payload.primary_artists);
  return { lookalike: list.find((r) => key(r.title, r.primary_artists) === wanted) };
}
