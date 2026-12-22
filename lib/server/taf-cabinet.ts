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

async function request(path: string, init: RequestInit, timeoutMs: number): Promise<Response> {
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
    20_000
  );
  await readJson(login, "вход не удался");
  const cookie = login.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  if (!cookie) throw new CabinetError("Кабинет TAF: вход изменился, сессия не получена.");

  const call = async (what: string, path: string, init: RequestInit = {}, timeoutMs = 30_000) =>
    readJson(await request(`${API}${path}`, { ...init, headers: { ...init.headers, cookie } }, timeoutMs), what);

  const upload = (what: string, path: string, file: Blob, filename: string) => {
    const body = new FormData();
    body.append("file", file, filename);
    return call(what, path, { method: "POST", body }, 120_000);
  };

  return {
    async list(): Promise<CabinetRelease[]> {
      const json = (await call("список релизов", "/releases")) as { releases?: CabinetRelease[] };
      if (!Array.isArray(json.releases)) throw new CabinetError("Кабинет TAF: изменился список релизов.");
      return json.releases;
    },
    async createDraft(payload: CabinetPayload): Promise<CabinetRelease> {
      return (await call("черновик не создан", "/releases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      })) as CabinetRelease;
    },
    uploadCover: (id: number, file: Blob, name: string) =>
      upload("обложка не загрузилась", `/releases/${id}/cover`, file, name),
    uploadAudio: (id: number, trackId: number, file: Blob, name: string) =>
      upload(`трек «${name}» не загрузился`, `/releases/${id}/tracks/${trackId}/audio`, file, name)
  };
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
