/**
 * Обход «HTML с кастомного домена ок, а /_next/static не грузится» (Safari, DNS, прокси у регистратора).
 * Задай в Vercel Production: NEXT_PUBLIC_ASSET_PREFIX=https://<project>.vercel.app (без слэша в конце) — чанки/CSS с технического домена.
 */
function normalizeAssetPrefix(raw) {
  if (raw == null || typeof raw !== "string") return undefined;
  const t = raw.trim().replace(/\/$/, "");
  if (!t) return undefined;
  try {
    const u = new URL(t);
    if (u.protocol !== "https:" && u.protocol !== "http:") return undefined;
    return t;
  } catch {
    return undefined;
  }
}

const assetPrefix = normalizeAssetPrefix(process.env.NEXT_PUBLIC_ASSET_PREFIX);

/** @type {import('next').NextConfig} */
const nextConfig = {
  ...(assetPrefix ? { assetPrefix } : {}),
  /**
   * @vercel/blob тянет undici с приватными полями (`#x in obj`), которые webpack в Next 14.1 не разбирает.
   * Эти пакеты подключаются на сервере как есть, без сборки.
   */
  serverExternalPackages: ["@vercel/blob", "undici"],
  webpack(config, { isServer }) {
    if (isServer) {
      config.externals = [...(config.externals ?? []), "undici", "@vercel/blob", "@vercel/blob/client"];
    }
    return config;
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // Мини-апп открывается во фрейме web.telegram.org; чужим сайтам встраивать нельзя (кликджекинг).
          {
            key: "Content-Security-Policy",
            value: "frame-ancestors 'self' https://web.telegram.org https://*.telegram.org"
          }
        ]
      },
      {
        source: "/_next/static/:path*",
        headers: [{ key: "Cross-Origin-Resource-Policy", value: "cross-origin" }]
      }
    ];
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "*.supabase.co",
        pathname: "/storage/v1/object/public/**"
      }
    ]
  }
};

export default nextConfig;
