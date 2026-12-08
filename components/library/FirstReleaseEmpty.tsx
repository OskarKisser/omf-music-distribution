"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { MotionConfig, motion, useReducedMotion, type Variants } from "motion/react";
import { DSP_REVIEW_DAYS_TEXT } from "@/lib/release-next-step";
import { REFEREE_DISCOUNT_RUB, formatRub } from "@/lib/referral";
import { hapticMap } from "@/lib/haptic-map";
import { ReferralInviteLink } from "@/components/ReferralCard";

export type FirstReleaseFormat = "single" | "multi" | "ep" | "album";

/**
 * Первый вход: «Что выпускаем?» — сразу спрашиваем формат, на один вопрос в анкете меньше.
 * Сингл — главная карточка с пластинкой, остальные форматы — ряд из трёх конвертов.
 * Анимации только transform/opacity; при prefers-reduced-motion всё появляется сразу.
 */

const PLATFORMS = ["Яндекс Музыка", "VK Музыка", "Звук", "МТС Музыка", "Spotify", "Apple Music", "YouTube Music", "Deezer"];

const MORE: { key: Exclude<FirstReleaseFormat, "single">; title: string; hint: string; sleeves: number }[] = [
  { key: "multi", title: "Мульти\u00adсингл", hint: "2 трека", sleeves: 2 },
  { key: "ep", title: "EP", hint: "3–6 треков", sleeves: 3 },
  { key: "album", title: "Альбом", hint: "от 7 треков", sleeves: 4 }
];

const list: Variants = { hidden: {}, show: { transition: { staggerChildren: 0.06, delayChildren: 0.04 } } };
const item: Variants = {
  hidden: { opacity: 0, y: 12 },
  show: { opacity: 1, y: 0, transition: { type: "spring", stiffness: 380, damping: 32 } }
};

/** Пластинка: бороздки — повторяющийся радиальный градиент, без картинок. */
function Vinyl({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={className}
      style={{
        borderRadius: "50%",
        background:
          "radial-gradient(circle, var(--omf-ink) 0 5%, var(--omf-ultra) 5.5% 19%, transparent 19.5%), repeating-radial-gradient(circle, #15161c 0 1.5px, #22242d 1.5px 3px)",
        boxShadow: "0 10px 24px -10px rgba(0,0,0,0.8)"
      }}
    />
  );
}

/** Стопка конвертов: сколько конвертов, столько «частей» в релизе (условно). */
function SleeveStack({ count }: { count: number }) {
  return (
    <span aria-hidden className="relative block h-[58px] w-[64px]">
      {Array.from({ length: count }, (_, i) => {
        const front = i === count - 1;
        return (
          <span
            key={i}
            className="absolute bottom-0 h-[46px] w-[46px] rounded-[9px] border border-[var(--omf-line-strong)]"
            style={{
              left: i * (18 / Math.max(count - 1, 1)),
              transform: `rotate(${(i - (count - 1) / 2) * 7}deg)`,
              background: front ? "var(--omf-accent-gradient)" : "var(--omf-surface-2)",
              opacity: front ? 1 : 0.55 + (i / count) * 0.45,
              boxShadow: front ? "var(--omf-accent-glow)" : undefined
            }}
          />
        );
      })}
    </span>
  );
}

type Props = {
  artistName: string;
  username?: string | null;
  onCreate: (format: FirstReleaseFormat) => void;
  /** Пришёл по приглашению — скидка на первый релиз ещё не использована. */
  referralDiscountPending: boolean;
  showInvite: boolean;
};

export function FirstReleaseEmpty({ artistName, username, onCreate, referralDiscountPending, showInvite }: Props) {
  const reduce = useReducedMotion();
  const pick = (f: FirstReleaseFormat) => {
    hapticMap.impactLight();
    onCreate(f);
  };

  return (
    <MotionConfig reducedMotion="user">
      <motion.div className="mx-auto max-w-lg" variants={list} initial={reduce ? false : "hidden"} animate="show">
        <motion.div variants={item}>
          <Link
            href="/settings"
            aria-label={`Профиль: ${artistName}`}
            className="omf-focus inline-flex min-w-0 items-center gap-2.5 rounded-full pr-2"
          >
            <span
              aria-hidden
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[15px] font-semibold text-[var(--omf-on-accent)]"
              style={{ background: "var(--omf-accent-gradient)" }}
            >
              {(artistName.trim()[0] ?? "?").toUpperCase()}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[15px] font-semibold text-omf-ink">{artistName}</span>
              {username ? <span className="block truncate text-[13px] text-omf-graphite">@{username}</span> : null}
            </span>
          </Link>
        </motion.div>

        <motion.h1
          variants={item}
          className="mt-7 text-[40px] font-bold leading-[0.95] tracking-[-0.05em] text-omf-ink"
        >
          Что
          <br />
          выпускаем?
        </motion.h1>

        <motion.p variants={item} className="mt-3 text-[15px] leading-snug text-omf-graphite">
          {PLATFORMS.slice(0, 3).join(", ")} и ещё {PLATFORMS.length - 3}. На площадках через {DSP_REVIEW_DAYS_TEXT} после
          проверки.
        </motion.p>

        {referralDiscountPending ? (
          <motion.p variants={item} className="mt-2 text-[14px] text-omf-yellow">
            −{formatRub(REFEREE_DISCOUNT_RUB)} на первый релиз по приглашению друга
          </motion.p>
        ) : null}

        <motion.button
          variants={item}
          type="button"
          whileTap={{ scale: 0.98 }}
          onClick={() => pick("single")}
          aria-label="Сингл, один трек"
          className="omf-focus relative mt-6 flex h-[164px] w-full overflow-hidden rounded-[26px] p-5 text-left text-[var(--omf-on-accent)]"
          style={{ background: "var(--omf-accent-gradient)", boxShadow: "0 18px 40px -22px color-mix(in srgb, var(--omf-ultra) 75%, transparent)" }}
        >
          <span className="relative z-10 flex h-full max-w-[52%] flex-col">
            <span className="text-[13px] font-medium opacity-75">С него начинают чаще всего</span>
            <span className="mt-auto block text-[30px] font-bold leading-none tracking-[-0.03em]">Сингл</span>
            <span className="mt-1.5 flex items-center gap-2 text-[15px] opacity-80">
              Один трек
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--omf-on-accent)_14%,transparent)]">
                <ArrowRight className="h-4 w-4" aria-hidden />
              </span>
            </span>
          </span>
          <span aria-hidden className="absolute -right-3 top-1/2 h-[128px] w-[176px] -translate-y-1/2">
            <motion.span
              className="absolute right-[34px] top-1 block h-[120px] w-[120px]"
              initial={reduce ? false : { x: 0, rotate: -30 }}
              animate={{ x: -40, rotate: 0 }}
              transition={{ type: "spring", stiffness: 120, damping: 18, delay: 0.35 }}
            >
              <Vinyl className="block h-full w-full" />
            </motion.span>
            <span
              className="absolute right-0 top-0 h-[128px] w-[128px] rounded-[14px]"
              style={{
                background: "linear-gradient(145deg, color-mix(in srgb, var(--omf-ultra) 55%, #000), color-mix(in srgb, var(--omf-ultra) 25%, #000))",
                boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.12), -12px 0 24px -12px rgba(0,0,0,0.6)"
              }}
            >
              <span className="absolute bottom-3 left-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-white/60">
                omf
              </span>
            </span>
          </span>
        </motion.button>

        <motion.ul variants={item} className="mt-3 grid grid-cols-3 gap-2.5">
          {MORE.map((f) => (
            <li key={f.key} className="min-w-0">
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={() => pick(f.key)}
                className="omf-focus omf-card flex h-full w-full flex-col items-start p-2.5 pb-3 text-left"
              >
                <SleeveStack count={f.sleeves} />
                <span className="mt-3 block w-full text-[15px] font-semibold leading-tight tracking-[-0.02em] text-omf-ink [hyphens:manual]">
                  {f.title}
                </span>
                <span className="mt-0.5 block text-[13px] text-omf-graphite">{f.hint}</span>
              </motion.button>
            </li>
          ))}
        </motion.ul>

        <motion.p variants={item} className="mt-5 text-center text-[13px] text-omf-faint">
          Черновик сохраняется, можно закончить потом.
        </motion.p>
        {showInvite ? (
          <div className="mt-2 flex justify-center">
            <ReferralInviteLink />
          </div>
        ) : null}
      </motion.div>
    </MotionConfig>
  );
}
