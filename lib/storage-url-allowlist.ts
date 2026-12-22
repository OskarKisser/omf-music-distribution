/**
 * Какие URL файлов релиза мы принимаем от клиента и потом скачиваем на сервере.
 * Только наши хранилища: Supabase Storage проекта, Vercel Blob, S3_PUBLIC_BASE_URL.
 * Иначе клиент мог бы подсунуть адрес внутренней сети (SSRF) или чужой бакет.
 */
function supabaseOrigin(): string | null {
  const raw = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  if (!raw) return null;
  try {
    return new URL(raw).origin;
  } catch {
    return null;
  }
}

function s3PublicBase(): string | null {
  const raw = process.env.S3_PUBLIC_BASE_URL?.trim().replace(/\/+$/, "");
  return raw ? `${raw}/` : null;
}

/** Бакеты Supabase, в которых лежат файлы релизов. */
const RELEASE_BUCKETS = new Set(["artwork", "audio", "releases"]);

/** Путь объекта внутри нашего хранилища или null, если URL не наш. */
function storageObjectPath(value: string): string | null {
  let u: URL;
  try {
    u = new URL(value.trim());
  } catch {
    return null;
  }
  if (u.username || u.password) return null;

  const sb = supabaseOrigin();
  if (sb && u.origin === sb) {
    const m = u.pathname.match(/^\/storage\/v1\/object\/(?:public|sign)\/([^/]+)\/(.+)$/);
    if (!m || !RELEASE_BUCKETS.has(m[1])) return null;
    return safeDecode(m[2]);
  }

  if (u.protocol === "https:" && /\.(?:public|private)\.blob\.vercel-storage\.com$/i.test(u.hostname)) {
    return safeDecode(u.pathname.replace(/^\/+/, ""));
  }

  const s3 = s3PublicBase();
  if (s3 && u.href.startsWith(s3)) return safeDecode(u.href.slice(s3.length).split(/[?#]/)[0]);

  return null;
}

/** Файл в приватном хранилище Vercel Blob: без временной ссылки сервера не открывается. */
export function isPrivateBlobUrl(value: string): boolean {
  try {
    const u = new URL(value.trim());
    return u.protocol === "https:" && u.hostname.toLowerCase().endsWith(".private.blob.vercel-storage.com");
  } catch {
    return false;
  }
}

function safeDecode(p: string): string | null {
  try {
    const d = decodeURIComponent(p);
    return d.split("/").includes("..") ? null : d;
  } catch {
    return null;
  }
}

export function isAllowedStorageUrl(value: string): boolean {
  return storageObjectPath(value) !== null;
}

/** Сегмент владельца в путях хранилища: `user_id`, который пишет create-draft (или telegram_id у старых строк). */
export function releaseStorageOwnerSegment(row: Record<string, unknown>): number | null {
  const n = Number(row.user_id ?? row.telegram_id);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : null;
}

/** URL в нашем хранилище и в папке именно этого релиза: `<владелец>/<releaseId>/…`. */
export function isReleaseFileUrl(value: string, row: Record<string, unknown>, releaseId: string): boolean {
  const path = storageObjectPath(value);
  const owner = releaseStorageOwnerSegment(row);
  return path !== null && owner !== null && path.startsWith(`${owner}/${releaseId}/`);
}

export const STORAGE_URL_NOT_ALLOWED = "URL файла должен указывать на хранилище сервиса.";
