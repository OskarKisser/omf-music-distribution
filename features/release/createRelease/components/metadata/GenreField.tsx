import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { FormFieldError } from "@/components/FormFieldError";
import { WIZARD_FIELD_LABEL_CLASS } from "@/lib/glass-form-classes";
import { hapticMap } from "@/lib/haptic-map";
import { GENRE_OPTIONS, normalizeGenre } from "@/lib/release-rights";

/** Сколько жанров видно чипами сразу; остальные — по «Ещё N». */
const GENRE_CHIPS_VISIBLE = 10;

type Props = {
  value: string;
  onSelect: (value: string) => void;
  errorMessage?: string;
};

export function GenreField({ value, onSelect, errorMessage }: Props) {
  const currentGenre = normalizeGenre(value);
  const [showAllGenres, setShowAllGenres] = useState(false);
  /** Сохранённый жанр среди скрытых чипов — сразу показываем все, чтобы выбор был виден. */
  useEffect(() => {
    if (showAllGenres || !currentGenre) return;
    const idx = GENRE_OPTIONS.findIndex((g) => g.value === currentGenre);
    if (idx >= GENRE_CHIPS_VISIBLE) setShowAllGenres(true);
  }, [currentGenre, showAllGenres]);

  return (
    <div className="min-w-0 space-y-2">
      <span id="meta-genre-label" className={`block ${WIZARD_FIELD_LABEL_CLASS}`}>
        Жанр
      </span>
      <div role="group" aria-labelledby="meta-genre-label" className="flex flex-wrap gap-2">
        {(showAllGenres ? GENRE_OPTIONS : GENRE_OPTIONS.slice(0, GENRE_CHIPS_VISIBLE)).map((g) => {
          const on = currentGenre === g.value;
          return (
            <motion.button
              key={g.value}
              type="button"
              whileTap={{ scale: 0.95 }}
              aria-pressed={on}
              onClick={() => {
                hapticMap.impactLight();
                onSelect(g.value);
              }}
              className={`omf-focus h-9 rounded-full px-3.5 text-[14px] font-medium transition-colors ${
                on ? "text-omf-on-accent" : "bg-omf-surface text-omf-ink"
              }`}
              style={on ? { background: "var(--omf-accent-gradient)" } : undefined}
            >
              {g.label}
            </motion.button>
          );
        })}
        {!showAllGenres ? (
          <button
            type="button"
            onClick={() => setShowAllGenres(true)}
            className="omf-focus h-9 rounded-full border border-[var(--omf-line-strong)] px-3.5 text-[14px] text-omf-graphite"
          >
            Ещё {GENRE_OPTIONS.length - GENRE_CHIPS_VISIBLE}
          </button>
        ) : null}
      </div>
      <FormFieldError message={errorMessage} />
    </div>
  );
}
