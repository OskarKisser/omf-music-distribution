"use client";

import { useState, useCallback, useEffect } from "react";
import useSWR from "swr";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, HelpCircle, Shield } from "lucide-react";
import { ScreenBack } from "@/components/ui/ScreenBack";
import { NumberTicker } from "@/components/magicui/number-ticker";
import { isAdminUi, isAdminUiByWebSession, peekWebAdminUi } from "@/lib/admin";
import { fetchAdminModerationQueue } from "@/features/admin/moderation-queue";
import { fetchAdminAwaitingLink } from "@/features/admin/awaiting-link";
import { openTelegramChat } from "@/lib/open-smart-link";
import { SWR_LIST_OPTIONS } from "@/lib/swr-config";
import { getTelegramApiAuthHeaders, getTelegramUsername } from "@/lib/telegram";
import { useReleases } from "@/lib/hooks/useReleases";
import { pickHeroArtistName } from "@/lib/artist-name";
import { toast } from "sonner";
import { useIsTelegramMiniApp } from "@/lib/hooks/useIsTelegramMiniApp";
import { useLogout, useWebAuth } from "@/lib/hooks/useWebAuth";
import type { UserPreferences } from "@/app/api/settings/preferences/route";
import { ReferralCard } from "@/components/ReferralCard";
import { pluralRu } from "@/lib/release-next-step";

// ─── Fetcher ──────────────────────────────────────────────────────────────────

async function fetchPreferences(): Promise<UserPreferences> {
  const res = await fetch("/api/settings/preferences", {
    headers: getTelegramApiAuthHeaders()
  });
  const json: unknown = await res.json();
  if (!res.ok || typeof json !== "object" || json === null || !("preferences" in json)) {
    throw new Error("Не удалось загрузить настройки.");
  }
  return (json as { preferences: UserPreferences }).preferences;
}

async function savePreferences(
  patch: Partial<Omit<UserPreferences, "user_id" | "updated_at">>
): Promise<UserPreferences> {
  const res = await fetch("/api/settings/preferences", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...getTelegramApiAuthHeaders()
    },
    body: JSON.stringify(patch)
  });
  const json: unknown = await res.json();
  if (!res.ok || typeof json !== "object" || json === null || !("preferences" in json)) {
    throw new Error("Не удалось сохранить настройки.");
  }
  return (json as { preferences: UserPreferences }).preferences;
}

// ─── Toggle row ───────────────────────────────────────────────────────────────

function ToggleRow({
  label,
  hint,
  checked,
  onChange,
  disabled
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex w-full items-center justify-between gap-4 border-b border-[var(--omf-line)] py-3.5">
      <div className="min-w-0">
        <p className="text-[15px] text-omf-ink">{label}</p>
        {hint ? <p className="mt-0.5 text-[13px] text-omf-graphite">{hint}</p> : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`omf-focus relative inline-flex h-8 w-[52px] shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
          checked ? "bg-omf-green" : "bg-omf-line-strong"
        }`}
      >
        <span
          className={`inline-block h-6 w-6 rounded-full bg-white transition-transform ${
            checked ? "translate-x-[25px]" : "translate-x-[3px]"
          }`}
        />
      </button>
    </div>
  );
}

const NOTIFY_ROWS = [
  { key: "push_notifications", label: "Решение модератора", hint: "Принят релиз или нужно что-то поправить" },
  { key: "notify_draft_reminder", label: "Напоминание о черновике", hint: "Если релиз начат и не отправлен" },
  { key: "notify_release_day", label: "Вокруг выхода релиза", hint: "Поздравим, напомним про питчинг, промо и следующий релиз" }
] as const;

type NotifyKey = (typeof NOTIFY_ROWS)[number]["key"];

/** Бот, в который приходят все сообщения. */
const BOT_USERNAME = process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME?.trim() || "OMF_DISTRIBUTION_BOT";

/** Группа строк на подложке: как в системных настройках, без пустых полос между пунктами. */
function Group({ children }: { children: React.ReactNode }) {
  return <div className="glass-card overflow-hidden !rounded-[20px] px-4 py-0 [&>*:last-child]:border-b-0">{children}</div>;
}

const rowClass = "flex min-h-[52px] w-full items-center gap-3 border-b border-[var(--omf-line)] py-3 text-left text-[15px]";

function SectionTitle({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <h2 id={id} className="mb-2 mt-7 px-1 text-[13px] font-medium text-omf-graphite">
      {children}
    </h2>
  );
}

/** Для админа — вход в работу в один тап и что там ждёт. Счётчики из того же кэша, что у модерации. */
function AdminShortcut() {
  const { data: queue } = useSWR(["admin-moderation-queue"] as const, () => fetchAdminModerationQueue(), SWR_LIST_OPTIONS);
  const { data: awaiting } = useSWR(["admin-awaiting-link"] as const, fetchAdminAwaitingLink, SWR_LIST_OPTIONS);
  const parts: string[] = [];
  if (queue) parts.push(queue.length > 0 ? `${queue.length} ${pluralRu(queue.length, ["ждёт", "ждут", "ждут"])} решения` : "очередь пуста");
  if (awaiting && awaiting.length > 0) parts.push(`${awaiting.length} ${pluralRu(awaiting.length, ["ждёт", "ждут", "ждут"])} ссылку`);
  return (
    <Link
      href="/admin"
      className="omf-focus glass-card mt-6 flex items-center gap-3 !rounded-[20px] px-4 py-3.5 text-omf-ink transition-transform active:scale-[0.99]"
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[var(--omf-accent-soft)] text-[var(--omf-ultra-text)]">
        <Shield className="h-5 w-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[16px] font-semibold tracking-[-0.01em]">Модерация</span>
        <span className="mt-0.5 block truncate text-[13px] text-omf-graphite">{parts.length > 0 ? parts.join(", ") : "Открыть"}</span>
      </span>
      <ChevronRight className="h-5 w-5 shrink-0 text-omf-faint" aria-hidden />
    </Link>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function SettingsPage() {
  const router = useRouter();
  const isTelegramContext = useIsTelegramMiniApp();
  const { releases, greetingName } = useReleases();
  const webUser = useWebAuth();
  const artistName = pickHeroArtistName(releases, greetingName);
  const tgUsername = isTelegramContext ? getTelegramUsername() : null;
  const accountLine = tgUsername ? `@${tgUsername}` : (webUser?.email ?? null);
  const {
    data: prefs,
    isLoading,
    mutate
  } = useSWR(isTelegramContext ? "settings-preferences" : null, fetchPreferences, {
    revalidateOnFocus: false
  });

  const [savingKey, setSavingKey] = useState<NotifyKey | null>(null);
  const [isAdmin, setIsAdmin] = useState(peekWebAdminUi);
  useEffect(() => {
    setIsAdmin((prev) => prev || isAdminUi());
    void isAdminUiByWebSession().then((v) => v && setIsAdmin(true));
  }, []);
  const isWeb = !isTelegramContext;

  // ─── Handlers ──────────────────────────────────────────────────────────────

  const handleToggle = useCallback(
    async (key: NotifyKey, value: boolean) => {
      setSavingKey(key);
      try {
        const updated = await savePreferences({ [key]: value });
        await mutate(updated, { revalidate: false });
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Не удалось сохранить. Попробуй ещё раз.");
      } finally {
        setSavingKey(null);
      }
    },
    [mutate]
  );

  const total = releases.length;
  const live = releases.filter((r) => r.status === "ready").length;
  const inReview = releases.filter((r) => r.status === "processing").length;

  // ─── Render ─────────────────────────────────────────────────────────────────

  const initial = (artistName.trim().charAt(0) || "•").toUpperCase();

  return (
    <div className="mx-auto w-full max-w-lg px-1 pb-40 pt-4 text-omf-ink">
      <ScreenBack
        label="Релизы"
        onBack={() => {
          if (window.history.length > 1) router.back();
          else router.push("/library");
        }}
      />

      <header className="mt-4 flex items-center gap-3.5">
        <span
          className="flex h-[72px] w-[72px] shrink-0 items-center justify-center rounded-full text-[28px] font-bold text-omf-on-accent shadow-[var(--omf-accent-glow)]"
          style={{ background: "var(--omf-accent-gradient)" }}
          aria-hidden
        >
          {initial}
        </span>
        <div className="min-w-0">
          <h1 className="truncate text-[30px] font-bold leading-none tracking-[-0.04em]">{artistName}</h1>
          {accountLine || isAdmin ? (
            <p className="mt-1.5 truncate text-[13px] text-omf-graphite">
              {[accountLine, isAdmin ? "админ" : null].filter(Boolean).join(", ")}
            </p>
          ) : null}
        </div>
      </header>

      {isAdmin ? <AdminShortcut /> : null}

      {total > 0 ? (
        <dl className="mt-6 grid grid-cols-3 gap-2">
          {[
            [total, pluralRu(total, ["релиз", "релиза", "релизов"])],
            [live, "на площадках"],
            [inReview, "на проверке"]
          ].map(([n, label]) => (
            <div key={String(label)} className="min-w-0 rounded-[16px] bg-omf-surface px-3 py-3">
              <dt className="sr-only">{label}</dt>
              <dd>
                <NumberTicker value={Number(n)} className="block text-[26px] font-bold leading-none tracking-[-0.03em]" />
                <span className="mt-1 block text-[12px] leading-tight text-omf-graphite">{label}</span>
              </dd>
            </div>
          ))}
        </dl>
      ) : null}

      {isWeb && webUser ? (
        <section aria-labelledby="account-title">
          <SectionTitle id="account-title">Аккаунт</SectionTitle>
          <Group>
            <div className={rowClass}>
              <span className="flex-1 text-omf-ink">Почта</span>
              <span className="min-w-0 max-w-[60%] truncate text-[14px] text-omf-graphite">{webUser.email}</span>
            </div>
            <Link href="/auth/update-password" className={`omf-focus ${rowClass}`}>
              <span className="flex-1 text-omf-ink">Пароль</span>
              <span className="text-[14px] text-omf-graphite">Сменить</span>
              <ChevronRight className="h-4 w-4 text-omf-faint" aria-hidden />
            </Link>
          </Group>
        </section>
      ) : null}

      <section aria-labelledby="notify-title">
        <SectionTitle id="notify-title">Уведомления в Telegram</SectionTitle>
        {isWeb ? (
          <Group>
            <div className={rowClass}>
              <span className="min-w-0 flex-1">
                <span className="block text-omf-ink">Приходят в бот</span>
                <span className="mt-0.5 block text-[13px] text-omf-graphite">В вебе новое отмечено в релизах</span>
              </span>
              <button
                type="button"
                onClick={() => openTelegramChat(BOT_USERNAME)}
                className="omf-focus shrink-0 rounded-full py-1 text-[14px] text-omf-ultra-text hover:text-omf-ink"
              >
                Открыть бота
              </button>
            </div>
          </Group>
        ) : isLoading ? (
          <Group>
            {NOTIFY_ROWS.map((r) => (
              <div key={r.key} aria-busy="true" className="flex items-center justify-between border-b border-[var(--omf-line)] py-4">
                <div className="h-4 w-44 skeleton-shimmer-bg rounded" />
                <div className="h-8 w-[52px] skeleton-shimmer-bg rounded-full" />
              </div>
            ))}
          </Group>
        ) : (
          <Group>
            {NOTIFY_ROWS.map((r) => (
              <ToggleRow
                key={r.key}
                label={r.label}
                hint={r.hint}
                checked={prefs?.[r.key] ?? true}
                onChange={(v) => void handleToggle(r.key, v)}
                disabled={savingKey === r.key}
              />
            ))}
          </Group>
        )}
      </section>

      {isTelegramContext ? (
        <div className="mt-7">
          <ReferralCard />
        </div>
      ) : null}

      <section aria-labelledby="more-title">
        <SectionTitle id="more-title">Ещё</SectionTitle>
        <Group>
          <Link href="/requirements" className={`omf-focus ${rowClass}`}>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-omf-surface-2 text-omf-graphite">
              <HelpCircle className="h-[18px] w-[18px]" aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-omf-ink">Помощь и правила</span>
              <span className="block text-[13px] text-omf-graphite">Аудио, обложка, сроки</span>
            </span>
            <ChevronRight className="h-4 w-4 text-omf-faint" aria-hidden />
          </Link>
          <WebLogoutButton />
        </Group>
      </section>
    </div>
  );
}

function WebLogoutButton() {
  const webUser = useWebAuth();
  const { logout } = useLogout();
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  // Показываем только для веб-пользователей (не в Telegram)
  if (typeof window === "undefined") return null;
  if (window.Telegram?.WebApp?.initData) return null;
  if (!webUser) return null;

  const handleLogout = async () => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    try {
      await logout();
    } catch (err) {
      console.error("Logout error:", err);
      toast.error("Не получилось выйти. Попробуй ещё раз.");
      setIsLoggingOut(false);
    }
  };

  return (
    <button
      type="button"
      onClick={handleLogout}
      disabled={isLoggingOut}
      className={`omf-focus ${rowClass} text-omf-red disabled:opacity-50`}
    >
      {isLoggingOut ? "Выходим…" : "Выйти из аккаунта"}
    </button>
  );
}
