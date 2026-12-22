import { isAssetsComplete, isMetadataComplete, isTracksComplete } from "./schemas";
import type { CreateReleaseDraftStore } from "./store";

/*
 * Проверка шагов мастера. Отдельно от стора: стор нужен на каждом экране, а схемы zod (около 24 КБ) — только в мастере.
 */
export const selectIsMetadataComplete = (s: CreateReleaseDraftStore) => isMetadataComplete(s.metadata);
export const selectIsAssetsComplete = (s: CreateReleaseDraftStore) => isAssetsComplete({ artworkUrl: s.artworkUrl });
export const selectIsTracksComplete = (s: CreateReleaseDraftStore) =>
  isTracksComplete({ tracks: s.tracks }, s.metadata.releaseType);
