"use client";

import { getReleaseWithTracks } from "@/repositories/releases/queries";
import { ReleaseApiError } from "@/lib/api/release-client";

/**
 * Кэш карточки релиза на сеанс вкладки: повторное открытие — мгновенно, свежие данные догружаются фоном.
 * `prefetchReleaseDetails` стартует запрос по нажатию в списке, чтобы он шёл параллельно с переходом.
 */
export type ReleaseDetailsData = Awaited<ReturnType<typeof getReleaseWithTracks>> | null;

const settled = new Map<string, ReleaseDetailsData>();
const inflight = new Map<string, Promise<ReleaseDetailsData>>();

export function getCachedReleaseDetails(id: string): ReleaseDetailsData | undefined {
  return settled.get(id);
}

/** Запрос карточки с разделением одного запроса между списком и экраном. 404/403 → null. */
export function loadReleaseDetails(id: string): Promise<ReleaseDetailsData> {
  const pending = inflight.get(id);
  if (pending) return pending;
  const p = getReleaseWithTracks(id)
    .catch((e: unknown) => {
      if (e instanceof ReleaseApiError && (e.status === 404 || e.status === 403)) return null;
      throw e;
    })
    .then((data) => {
      if (data) settled.set(id, data);
      else settled.delete(id);
      return data;
    })
    .finally(() => inflight.delete(id));
  inflight.set(id, p);
  return p;
}

export function prefetchReleaseDetails(id: string): void {
  loadReleaseDetails(id).catch(() => {
    /* ошибку покажет экран релиза при своём запросе */
  });
}

/** После правок релиза (снятие, повторная отправка) старая копия не нужна. */
export function forgetReleaseDetails(id: string): void {
  settled.delete(id);
}

/** При выходе: следующий пользователь в этой вкладке не должен увидеть чужие карточки. */
export function clearReleaseDetailsCache(): void {
  settled.clear();
  inflight.clear();
}
