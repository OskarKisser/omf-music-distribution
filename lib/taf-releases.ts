import { cabinetMarker } from "@/lib/taf-cabinet-payload";

/** Релиз из кабинета TAF для списка в админке. */
export type TafRelease = {
  key: string;
  title: string;
  artist: string;
  releaseDate: string | null;
  upc: string | null;
  isrcs: string[];
  trackCount: number;
  /** live — уже у площадок, work — в работе, problem — вернули или ошибка, draft — черновик, removed — снят. */
  stage: "live" | "work" | "problem" | "draft" | "removed";
  statusLabel: string;
  /** Причина возврата, если TAF её написал. */
  note: string | null;
  coverUrl: string | null;
  /** Наш релиз, если он пришёл через бота. */
  ourReleaseId: string | null;
  smartLink: string | null;
};

export type TafCoverKind = "published" | "releases";
export type OurRelease = {
  id: string;
  title: string | null;
  track_name: string | null;
  artist_name: string | null;
  smart_link: string | null;
};
type Raw = Record<string, unknown>;

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const names = (v: unknown): string =>
  Array.isArray(v)
    ? v.map((x) => text(x && typeof x === "object" ? (x as Raw).name : x)).filter(Boolean).join(", ")
    : text(v);
const rawTracks = (r: Raw): Raw[] =>
  Array.isArray(r.tracks) ? r.tracks.filter((t): t is Raw => t != null && typeof t === "object") : [];
const upcKey = (v: unknown): string => text(v).replace(/\D/g, "").replace(/^0+/, "");
const fold = (v: unknown): string => text(v).toLocaleLowerCase("ru-RU").replace(/ё/g, "е").replace(/[^\p{L}\p{N}]+/gu, "");

const STALE_REQUEST_DAYS = 30;
const LIVE = new Set(["delivered", "platforms", "manual_delivered"]);
const LABELS: Record<string, string> = {
  draft: "черновик",
  submitted: "в очереди",
  in_distribution: "в работе",
  approved: "одобрен",
  koala_delivering: "передаётся",
  koala_draft: "заведён",
  moderation: "на модерации",
  codes_pending: "ждёт коды",
  rejected: "возвращён",
  error: "ошибка",
  manual_takedown: "снят"
};

function stageOf(status: string, key: string): TafRelease["stage"] {
  if (status === "manual_takedown") return "removed";
  if (status === "rejected" || status === "error" || key === "rejected" || key === "error") return "problem";
  if (status === "draft") return "draft";
  return LIVE.has(key) || LIVE.has(status) ? "live" : "work";
}

/**
 * Заявки кабинета и список вышедших в один список без повторов. Заявку прячем, когда релиз уже среди
 * вышедших (тот же ID у дистрибьютора или UPC): так же делает сам кабинет.
 */
export function buildTafReleases(
  requests: Raw[],
  published: Raw[],
  ours: OurRelease[],
  coverUrl: (kind: TafCoverKind, id: string) => string | null
): TafRelease[] {
  const byTitle = new Map<string, OurRelease[]>();
  for (const o of ours) {
    const k = fold(o.title || o.track_name);
    if (k) byTitle.set(k, [...(byTitle.get(k) ?? []), o]);
  }
  const findOurs = (r: Raw, request: Raw | undefined): OurRelease | undefined => {
    const note = text(request?.note_to_label);
    const marked = note ? ours.find((o) => note.includes(cabinetMarker(o.id))) : undefined;
    if (marked) return marked;
    const artist = fold(names(r.artists ?? r.primary_artists));
    // У сингла название релиза и трека бывают разными: «Stop staring» и «Stop staring (freestyle)».
    const tracks = rawTracks(r);
    const titles = [r.title, ...(tracks.length === 1 ? [tracks[0].title] : [])].map(fold);
    return titles.flatMap((t) => byTitle.get(t) ?? []).find((o) => {
      const a = fold(o.artist_name);
      return a !== "" && artist.includes(a);
    });
  };

  const toRow = (r: Raw, request: Raw | undefined, kind: TafCoverKind): TafRelease => {
    const id = text(r.id);
    const status = text(r.status);
    const key = text(r.cabinet_status_key) || status;
    const stage = kind === "published" ? "live" : stageOf(status, key);
    const own = findOurs(r, request);
    const tracks = rawTracks(r);
    return {
      key: `${kind}-${id}`,
      title: text(r.title) || "Без названия",
      artist: names(r.artists ?? r.primary_artists),
      releaseDate: /^\d{4}-\d{2}-\d{2}/.exec(text(r.release_date))?.[0] ?? null,
      upc: text(r.upc) || null,
      isrcs: tracks.map((t) => text(t.isrc)).filter(Boolean),
      trackCount: tracks.length,
      stage,
      statusLabel: stage === "live" ? "на площадках" : (LABELS[key] ?? (text(r.cabinet_status_label) || LABELS[status] || "в работе")),
      note: stage === "problem" ? text(r.error) || null : null,
      coverUrl: kind === "published" || r.has_cover === true ? coverUrl(kind, id) : null,
      ourReleaseId: own?.id ?? null,
      smartLink: own?.smart_link?.trim() || null
    };
  };

  /** Заявка, которую TAF не закрыл после выхода: та же песня того же артиста, дата рядом. */
  const isStale = (r: Raw, p: Raw): boolean => {
    const days = Math.abs(Date.parse(text(r.release_date)) - Date.parse(text(p.release_date))) / 86_400_000;
    return (
      stageOf(text(r.status), text(r.cabinet_status_key)) === "work" &&
      days <= STALE_REQUEST_DAYS &&
      fold(r.title) === fold(p.title) &&
      fold(names(r.primary_artists)) === fold(names(p.artists))
    );
  };

  const claimed = new Set<Raw>();
  const live = published.map((p) => {
    const id = text(p.id);
    const upc = upcKey(p.upc);
    const same = requests.filter(
      (r) =>
        text(r.status) !== "draft" &&
        (text(r.koala_release_id) === id || `taf-${text(r.id)}` === id || (upc !== "" && upcKey(r.upc) === upc))
    );
    // Снятый релиз и заявка в работе важнее строки каталога — их кабинет тоже показывает отдельно.
    same.filter((r) => ["live", "removed"].includes(stageOf(text(r.status), text(r.cabinet_status_key)))).forEach((r) => claimed.add(r));
    const stale = requests.filter((r) => isStale(r, p));
    stale.forEach((r) => claimed.add(r));
    return toRow(p, same[0] ?? stale[0], "published");
  });
  const active = requests.filter((r) => !claimed.has(r)).map((r) => toRow(r, r, "releases"));

  return [...active, ...live].sort((a, b) => (b.releaseDate ?? "9999").localeCompare(a.releaseDate ?? "9999"));
}

export type TafFilter = "all" | "live" | "work";

export function filterTafReleases(rows: TafRelease[], filter: TafFilter, query: string): TafRelease[] {
  const q = fold(query);
  return rows.filter((r) => {
    if (filter === "live" && r.stage !== "live") return false;
    if (filter === "work" && (r.stage === "live" || r.stage === "removed")) return false;
    return !q || [r.title, r.artist, r.upc, ...r.isrcs].some((v) => fold(v).includes(q));
  });
}
