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

export function isAllowedStorageUrl(value: string): boolean {
  let u: URL;
  try {
    u = new URL(value.trim());
  } catch {
    return false;
  }
  if (u.username || u.password) return false;

  const sb = supabaseOrigin();
  if (sb && u.origin === sb) {
    const m = u.pathname.match(/^\/storage\/v1\/object\/(?:public|sign)\/([^/]+)\//);
    return Boolean(m && RELEASE_BUCKETS.has(m[1]));
  }

  if (u.protocol === "https:" && u.hostname.toLowerCase().endsWith(".public.blob.vercel-storage.com")) {
    return true;
  }

  const s3 = s3PublicBase();
  if (s3 && u.href.startsWith(s3)) return true;

  return false;
}

export const STORAGE_URL_NOT_ALLOWED = "URL файла должен указывать на хранилище сервиса.";
