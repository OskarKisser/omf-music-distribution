import { get, put } from "@vercel/blob";
import sharp from "sharp";
import { privateAudioToken } from "@/lib/server/private-audio";
import { CabinetError, openCabinet } from "@/lib/server/taf-cabinet";
import type { TafCoverKind } from "@/lib/taf-releases";

type Raw = Record<string, unknown>;

/**
 * Последний удачный ответ кабинета TAF в закрытом хранилище. Экран читает его, а не кабинет:
 * тот временами отвечает 502 и на частые входы закрывает доступ минут на 15.
 */
export type TafSnapshot = {
  /** Когда список последний раз пришёл из кабинета. */
  syncedAt: string | null;
  /** Последняя попытка, в том числе неудачная: чаще TRY_EVERY_MS в кабинет не ходим. */
  triedAt: string;
  requests: Raw[];
  published: Raw[];
  /** `kind-id` → маленькая картинка data:, "" — обложки нет. */
  covers: Record<string, string>;
};

const PATHNAME = "taf/snapshot.json";
const TRY_EVERY_MS = 2 * 60 * 1000;
/** Обложки качаем по две: пачкой кабинет не выдерживает. Не успели — догрузим в следующий раз. */
const COVER_BUDGET_MS = 25_000;
const COVERS_AT_ONCE = 2;
const MAX_COVER_FAILURES = 3;
const COVER_PX = 112;

/** Храним только то, что показываем: без авторов, ссылок и почты отправителя. */
const FIELDS = [
  "id", "title", "status", "cabinet_status_key", "cabinet_status_label", "koala_release_id", "upc", "release_date",
  "error", "note_to_label", "has_cover", "primary_artists", "artists"
] as const;

function slim(r: Raw): Raw {
  const out: Raw = {};
  for (const f of FIELDS) if (r[f] != null) out[f] = r[f];
  out.tracks = (Array.isArray(r.tracks) ? (r.tracks as Raw[]) : []).map((t) => ({ title: t?.title, isrc: t?.isrc }));
  return out;
}

export async function readTafSnapshot(): Promise<TafSnapshot | null> {
  const file = await get(PATHNAME, { access: "private", token: privateAudioToken(), useCache: false });
  if (!file || file.statusCode !== 200) return null;
  return (await new Response(file.stream).json()) as TafSnapshot;
}

async function save(snapshot: TafSnapshot): Promise<void> {
  await put(PATHNAME, JSON.stringify(snapshot), {
    access: "private",
    token: privateAudioToken(),
    contentType: "application/json",
    addRandomSuffix: false,
    allowOverwrite: true,
    cacheControlMaxAge: 60
  });
}

function missingCovers(s: TafSnapshot): { key: string; kind: TafCoverKind; id: string }[] {
  const of = (kind: TafCoverKind, rows: Raw[]) =>
    rows
      .filter((r) => kind === "published" || r.has_cover === true)
      .map((r) => ({ key: `${kind}-${String(r.id)}`, kind, id: String(r.id) }))
      .filter((c) => /^[A-Za-z0-9-]{1,40}$/.test(c.id) && s.covers[c.key] === undefined);
  return [...of("releases", s.requests), ...of("published", s.published)];
}

/** Обновляет список одним входом в кабинет. Кабинет не ответил — прежний список остаётся. */
export async function syncTafSnapshot(
  credentials: { email: string; password: string },
  previous: TafSnapshot | null
): Promise<{ snapshot: TafSnapshot | null; error: string | null; coversLeft: number }> {
  if (previous && Date.now() - Date.parse(previous.triedAt) < TRY_EVERY_MS) {
    return { snapshot: previous, error: null, coversLeft: missingCovers(previous).length };
  }
  const triedAt = new Date().toISOString();
  try {
    const cabinet = await openCabinet(credentials);
    const [requests, published] = [await cabinet.list(), await cabinet.published()];
    const snapshot: TafSnapshot = {
      syncedAt: triedAt,
      triedAt,
      requests: (requests as unknown as Raw[]).map(slim),
      published: (published as unknown as Raw[]).map(slim),
      covers: {}
    };
    const keys = new Set([
      ...snapshot.requests.map((r) => `releases-${String(r.id)}`),
      ...snapshot.published.map((r) => `published-${String(r.id)}`)
    ]);
    for (const [k, v] of Object.entries(previous?.covers ?? {})) {
      // У черновика обложку ещё меняют — берём заново.
      const draft = snapshot.requests.some((r) => r.status === "draft" && k === `releases-${String(r.id)}`);
      if (keys.has(k) && !draft) snapshot.covers[k] = v;
    }

    const queue = missingCovers(snapshot);
    const deadline = Date.now() + COVER_BUDGET_MS;
    let failures = 0;
    const worker = async () => {
      while (queue.length > 0 && failures < MAX_COVER_FAILURES && Date.now() < deadline) {
        const c = queue.shift()!;
        try {
          const image = await cabinet.cover(c.kind, c.id);
          const small = image
            ? await sharp(image).resize(COVER_PX, COVER_PX, { fit: "cover" }).webp({ quality: 70 }).toBuffer()
            : null;
          snapshot.covers[c.key] = small ? `data:image/webp;base64,${small.toString("base64")}` : "";
        } catch {
          failures += 1;
        }
      }
    };
    await Promise.all(Array.from({ length: COVERS_AT_ONCE }, worker));
    // Обложки черновиков, которые сейчас не скачались, лучше показать прежними, чем никакими.
    for (const c of missingCovers(snapshot)) {
      const old = previous?.covers[c.key];
      if (old) snapshot.covers[c.key] = old;
    }
    await save(snapshot);
    return { snapshot, error: null, coversLeft: missingCovers(snapshot).length };
  } catch (e: unknown) {
    console.error("[taf-snapshot]", e instanceof Error ? e.message : "failed");
    const snapshot = previous ? { ...previous, triedAt } : { syncedAt: null, triedAt, requests: [], published: [], covers: {} };
    await save(snapshot).catch(() => undefined);
    return {
      snapshot,
      error: e instanceof CabinetError ? e.message : "Не удалось обновить список из TAF.",
      coversLeft: 0
    };
  }
}
