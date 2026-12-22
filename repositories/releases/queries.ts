import { releaseApiRequest } from "../../lib/api/release-client";
import type { ReleaseRecord, ReleaseStatus, ReleaseTrackRow, ReleaseType } from "./types";

/*
 * Чтение и запись своих релизов идут через API владельца (`/api/releases/*`, service role +
 * проверка initData / cookie-сессии). Прямой доступ к `releases`/`tracks` через anon-ключ закрыт RLS.
 */

/** Поля проверяет сервер (`create-draft`), здесь только убираем лишние пробелы. */
type CreateDraftReleaseInput = {
  client_request_id: string;
  artist_name: string;
  track_name: string;
  release_type: ReleaseType;
  genre: string;
  release_date: string;
  explicit: boolean;
};

/** PostgREST не должен получать ключи со значением `undefined` — ломает сериализацию/INSERT. */
function omitUndefinedFromRecord<T extends Record<string, unknown>>(obj: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(obj).filter(([, v]) => v !== undefined)
  ) as Partial<T>;
}

/**
 * Черновик (или обновление по `client_request_id`). Владельца сервер берёт из сессии
 * (Telegram initData или веб-cookie), а не из тела запроса.
 */
export async function createDraftRelease(input: CreateDraftReleaseInput): Promise<ReleaseRecord> {
  const body: CreateDraftReleaseInput = {
    ...input,
    artist_name: input.artist_name.trim(),
    track_name: input.track_name.trim(),
    genre: input.genre.trim()
  };
  const { record } = await releaseApiRequest<{ ok: true; record: ReleaseRecord }>(
    "/api/releases/create-draft",
    { method: "POST", body }
  );
  return record;
}

export type UpdateReleasePatch = {
  artist_name?: string;
  title?: string;
  release_type?: ReleaseType;
  genre?: string;
  release_date?: string;
  explicit?: boolean;
  isrc?: string | null;
  artwork_url?: string | null;
  status?: Extract<ReleaseStatus, "draft" | "pending">;
  error_message?: null;
  artist_links?: Record<string, unknown> | null;
  performance_language?: string | null;
  has_existing_profiles?: boolean;
  author_full_name?: string | null;
  music_author?: string | null;
  license_type?: string | null;
  tiktok_start_sec?: number | null;
  collaborators?: unknown;
  lyrics?: string | null;
};

/** Частичное обновление своего черновика (`/api/releases/save-draft-patch`, allowlist колонок). */
export async function updateRelease(
  id: string,
  payload: UpdateReleasePatch,
  options?: { keepalive?: boolean }
): Promise<ReleaseRecord> {
  const patch = omitUndefinedFromRecord(payload as Record<string, unknown>);
  const { record } = await releaseApiRequest<{ ok: true; record: ReleaseRecord }>(
    "/api/releases/save-draft-patch",
    { method: "POST", body: { releaseId: id, patch }, keepalive: options?.keepalive }
  );
  return record;
}

export async function getReleaseById(id: string): Promise<ReleaseRecord> {
  const { record } = await releaseApiRequest<{ ok: true; record: ReleaseRecord }>(
    `/api/releases/${encodeURIComponent(id)}`
  );
  return record;
}

/** Релиз вместе с треками (отсортированы по `index`). */
export async function getReleaseWithTracks(
  id: string
): Promise<{ record: ReleaseRecord; tracks: ReleaseTrackRow[] }> {
  const { record, tracks } = await releaseApiRequest<{
    ok: true;
    record: ReleaseRecord;
    tracks: ReleaseTrackRow[];
  }>(`/api/releases/${encodeURIComponent(id)}?tracks=1`);
  return { record, tracks: tracks ?? [] };
}

/** Последний незавершённый черновик текущего пользователя (для «Продолжить»). */
export async function getLatestDraftReleaseId(): Promise<string | null> {
  const { releaseId } = await releaseApiRequest<{ ok: true; releaseId: string | null }>(
    "/api/releases/latest-draft"
  );
  return releaseId ?? null;
}
