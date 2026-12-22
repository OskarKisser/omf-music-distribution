import "./globals.css";
import type { Metadata, Viewport } from "next";
import { Toaster } from "sonner";
import { Geologica } from "next/font/google";
import { AppProviders } from "@/components/AppProviders";
import { AppErrorBoundary } from "@/components/ErrorBoundary";
import { PageTransition } from "@/components/PageTransition";
import { InputFocusScroll } from "@/components/InputFocusScroll";
import { VisualViewportKeyboardBridge } from "@/components/VisualViewportKeyboardBridge";
import { HydrationSlot } from "@/components/HydrationSlot";
import { TelegramBootstrap } from "@/components/TelegramBootstrap";
import { TelegramWebAppScript } from "@/components/TelegramWebAppScript";
import { TelegramThemeSync, THEME_BOOT_SCRIPT } from "@/components/TelegramThemeSync";
import { AdaptiveLayout } from "@/components/AdaptiveLayout";
import { SessionExpiredScreen } from "@/components/SessionExpiredScreen";
function supabasePreconnectOrigin(): string | null {
  const raw = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!raw) return null;
  try {
    return new URL(raw).origin;
  } catch {
    return null;
  }
}

const geologica = Geologica({
  subsets: ["latin", "cyrillic"],
  variable: "--font-geologica",
  adjustFontFallback: false,
  display: "swap"
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"),
  title: "omf mini app",
  description: "Выпуск музыки на стриминги прямо из Telegram",
  /** Экран «Домой»: иконка и запуск без адресной строки. У /admin свой манифест (app/admin/layout.tsx). */
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    /** Opaque bar — без «затемняющих» полос как у black-translucent под вырезом / снизу */
    statusBarStyle: "black"
  }
};

/**
 * theme-color = базовый фон (--omf-bg), чтобы Safari/PWA не накладывал отличающуюся маску на системные полосы.
 */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  /** Android Chrome: layout подстраивается под клавиатуру (в паре с visualViewport на iOS). */
  interactiveWidget: "resizes-content",
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#1a1816" },
    { color: "#1a1816" }
  ]
};

/**
 * В адресе запуска Mini App есть `#tgWebApp…` — тогда сразу подключаем telegram-web-app.js (async).
 * Раньше его добавлял эффект после гидрации, и на холодном старте это стоило секунды.
 * id совпадает с TelegramWebAppScript, поэтому второй копии не будет.
 */
const TELEGRAM_SDK_EARLY_SCRIPT = `(function(){try{if(!/tgWebApp/i.test(location.hash+location.search))return;if(document.getElementById("telegram-web-app-js"))return;var s=document.createElement("script");s.id="telegram-web-app-js";s.async=true;s.src="https://telegram.org/js/telegram-web-app.js";document.head.appendChild(s);}catch(e){}})();`;

export default function RootLayout({
  children
}: {
  children: React.ReactNode;
}) {
  const supabaseOrigin = supabasePreconnectOrigin();

  return (
    <html lang="ru" className="dark" suppressHydrationWarning>
      <head>
        <HydrationSlot>
          <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
          {/* Запуск из Telegram: скрипт WebApp начинаем качать сразу из HTML, не дожидаясь React. */}
          <script dangerouslySetInnerHTML={{ __html: TELEGRAM_SDK_EARLY_SCRIPT }} />
          {/**
           * Было preconnect+TLS к Supabase: в части сетей (РФ, Safari) ранний preconnect
           * к внешнему origin иногда конкурирует с критичным `/_next/*` и тянет тайминги.
           * dns-prefetch — только подсказка резолву, без раннего TCP/TLS.
           */}
          {supabaseOrigin ? <link rel="dns-prefetch" href={supabaseOrigin} /> : null}
        </HydrationSlot>
      </head>
      <body
        className={`${geologica.variable} font-sans text-foreground antialiased`}
        style={{
          ["--bottom-nav-height" as string]: "4.5rem"
        }}
      >
        <TelegramWebAppScript />
        <TelegramBootstrap />
        <TelegramThemeSync />
        <SessionExpiredScreen />
        <InputFocusScroll />
        <VisualViewportKeyboardBridge />
        <Toaster richColors expand position="top-center" toastOptions={{ className: "omf-toast" }} />
        <div className="app-safe-shell">
          <AppProviders>
            <AppErrorBoundary>
              <AdaptiveLayout>
                <PageTransition>{children}</PageTransition>
              </AdaptiveLayout>
            </AppErrorBoundary>
          </AppProviders>
        </div>
      </body>
    </html>
  );
}
