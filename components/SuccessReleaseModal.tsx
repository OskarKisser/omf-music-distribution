"use client";

import { Bell, Check } from "lucide-react";
import { MotionConfig, motion, useReducedMotion, type Variants } from "motion/react";
import type { CreateReleaseSuccessSummary } from "@/features/release/createRelease/types";
import { ReleaseSleeve } from "@/components/ReleaseSleeve";
import { CoverWithVinyl } from "@/components/ui/CoverWithVinyl";
import { DSP_REVIEW_DAYS_TEXT, MODERATION_SLA_HOURS } from "@/lib/release-next-step";

type Props = {
  summary: CreateReleaseSuccessSummary;
  /** Решение придёт сообщением от бота (Mini App). На сайте без Telegram — нет. */
  notifiesInTelegram: boolean;
  onGoHome: () => void;
  onUploadAnother: () => void;
};

const list: Variants = { hidden: {}, show: { transition: { staggerChildren: 0.06 } } };
const item: Variants = {
  hidden: { opacity: 0, y: 10 },
  show: { opacity: 1, y: 0, transition: { type: "spring", stiffness: 400, damping: 34 } }
};

const STEPS = [
  { t: "Отправлен", s: "Сейчас", done: true },
  { t: "Проверка", s: `Обычно до ${MODERATION_SLA_HOURS} часов`, done: false },
  { t: "На площадках", s: `Через ${DSP_REVIEW_DAYS_TEXT} после проверки`, done: false }
];

/**
 * «Отправлено на проверку»: пластинка выезжает из обложки и делает оборот, галочка — пружиной,
 * ниже путь релиза тремя шагами. Только transform/opacity; при reduced-motion всё стоит на месте.
 */
export function SuccessReleaseModal({ summary, notifiesInTelegram, onGoHome, onUploadAnother }: Props) {
  const reduce = useReducedMotion();
  const title = (summary.releaseName ?? summary.trackName)?.trim() || "Релиз";

  return (
    <MotionConfig reducedMotion="user">
      <motion.div
        className="mx-auto flex w-full max-w-[420px] flex-col pb-6 pt-4"
        variants={list}
        initial={reduce ? false : "hidden"}
        animate="show"
      >
        <motion.div variants={item} className="relative w-fit">
          <CoverWithVinyl size={190} spin>
            <ReleaseSleeve
              seed={`${summary.artistName}-${title}`}
              title={title}
              artist={summary.artistName}
              coverUrl={summary.coverUrl ?? null}
              status={null}
              size="hero"
            />
          </CoverWithVinyl>
          <motion.span
            className="absolute left-[150px] top-[-10px] flex h-14 w-14 items-center justify-center rounded-full text-omf-on-accent"
            style={{ background: "var(--omf-accent-gradient)", boxShadow: "var(--omf-accent-glow)" }}
            initial={reduce ? false : { scale: 0, rotate: -40 }}
            animate={{ scale: 1, rotate: 0 }}
            transition={{ type: "spring", stiffness: 420, damping: 16, delay: 0.9 }}
            aria-hidden
          >
            <Check className="h-7 w-7" strokeWidth={3} />
          </motion.span>
        </motion.div>

        <motion.h1 variants={item} className="mt-8 break-words text-[36px] font-bold leading-[0.98] tracking-[-0.05em]">
          «{title}»
          <br />
          ушёл на проверку
        </motion.h1>

        <motion.ol variants={item} className="mt-6" aria-label="Путь релиза">
          {STEPS.map((st, i) => (
            <li key={st.t} className="relative flex gap-3 pb-4 last:pb-0">
              {i < STEPS.length - 1 ? (
                <span className="absolute left-[11px] top-6 h-[calc(100%-20px)] w-px bg-[var(--omf-line-strong)]" aria-hidden />
              ) : null}
              <span
                className={`relative mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${st.done ? "text-omf-on-accent" : "border border-[var(--omf-line-strong)] bg-omf-bg"}`}
                style={st.done ? { background: "var(--omf-accent-gradient)" } : undefined}
                aria-hidden
              >
                {st.done ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : <span className="h-1.5 w-1.5 rounded-full bg-omf-faint" />}
              </span>
              <span>
                <span className="block text-[16px] font-semibold">{st.t}</span>
                <span className="block text-[14px] text-omf-graphite">{st.s}</span>
              </span>
            </li>
          ))}
        </motion.ol>

        <motion.p variants={item} className="mt-5 flex items-center gap-2.5 rounded-[16px] bg-omf-surface px-4 py-3 text-[14px] text-omf-graphite">
          <Bell className="h-[18px] w-[18px] shrink-0 text-omf-ultra-text" aria-hidden />
          {notifiesInTelegram
            ? "Напишем в этот бот, как только будет решение"
            : "Когда будет решение, статус обновится в списке релизов"}
        </motion.p>

        <motion.div variants={item} className="mt-8 flex flex-col gap-2.5">
          <motion.button
            type="button"
            whileTap={{ scale: 0.98 }}
            onClick={onGoHome}
            className="omf-focus h-[52px] rounded-[16px] text-[15px] font-semibold text-omf-on-accent"
            style={{ background: "var(--omf-accent-gradient)", boxShadow: "var(--omf-accent-glow)" }}
          >
            К моим релизам
          </motion.button>
          <button type="button" onClick={onUploadAnother} className="omf-focus h-[52px] rounded-[16px] text-[15px] font-semibold text-omf-ink">
            Выпустить ещё один
          </button>
        </motion.div>
      </motion.div>
    </MotionConfig>
  );
}
