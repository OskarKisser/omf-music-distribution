/**
 * Номер файла трека в хранилище (`…/tracks/<n>.wav`) не обязан совпадать с местом трека в релизе.
 * Если удалить трек из середины, остальные сдвигаются, а их файлы остаются под прежними номерами.
 * Поэтому перед загрузкой берём номер, который не занят файлом другого трека, — иначе перезапишем чужое аудио.
 */
const MAX_SLOT = 99;

export function trackSlotFromUrl(url: string | null | undefined): number | null {
  const m = /\/tracks\/(\d+)\.wav(?:[?#]|$)/.exec(url ?? "");
  return m ? Number(m[1]) : null;
}

export function pickTrackUploadSlot(args: {
  index: number;
  urls: readonly (string | null | undefined)[];
  /** Номера, в которые прямо сейчас грузятся другие треки. */
  busy?: ReadonlySet<number>;
}): number {
  const taken = new Set<number>(args.busy);
  args.urls.forEach((url, i) => {
    const slot = trackSlotFromUrl(url);
    if (i !== args.index && slot != null) taken.add(slot);
  });
  if (!taken.has(args.index)) return args.index;
  for (let slot = 0; slot <= MAX_SLOT; slot += 1) {
    if (!taken.has(slot)) return slot;
  }
  throw new Error("Слишком много треков в релизе.");
}
