import { useMemo, useState } from "react";
import { motion } from "motion/react";
import { useController, type Control } from "react-hook-form";
import { FormFieldError } from "@/components/FormFieldError";
import { WheelDatePicker } from "@/components/ui/WheelDatePicker";
import type { CreateMetadata } from "@/features/release/createRelease/types";
import { GLASS_DATE_WRAP_BASE, WIZARD_FIELD_LABEL_CLASS } from "@/lib/glass-form-classes";
import { hapticMap } from "@/lib/haptic-map";
import { borderForDateWrap } from "./field-borders";

const SHORT_MONTHS = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
/** «2026-12-18» → «18 дек». */
function formatShortDay(ymd: string): string {
  const [, m, d] = ymd.split("-").map(Number);
  return `${d} ${SHORT_MONTHS[(m ?? 1) - 1] ?? ""}`.trim();
}

/** Дата выхода: три ближайшие пятницы или своя дата. */
export function ReleaseDateField({ control }: { control: Control<CreateMetadata> }) {
  const { field, fieldState } = useController({ name: "releaseDate", control });
  const minReleaseDate = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const min = new Date(today);
    min.setDate(min.getDate() + 5);
    const year = min.getFullYear();
    const month = String(min.getMonth() + 1).padStart(2, "0");
    const day = String(min.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }, []);
  const minReleaseDateLabel = useMemo(
    () =>
      new Date(`${minReleaseDate}T12:00:00`).toLocaleDateString("ru-RU", { day: "numeric", month: "long" }),
    [minReleaseDate]
  );

  /** Три ближайшие пятницы не раньше минимальной даты: релизы на площадках выходят по пятницам. */
  const fridayOptions = useMemo(() => {
    const d = new Date(`${minReleaseDate}T12:00:00`);
    d.setDate(d.getDate() + ((5 - d.getDay() + 7) % 7));
    return [0, 7, 14].map((offset) => {
      const x = new Date(d);
      x.setDate(d.getDate() + offset);
      return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
    });
  }, [minReleaseDate]);
  const [dateOtherMode, setDateOtherMode] = useState(false);

  const isEarlyReleaseDate = useMemo(() => {
    const d = field.value?.trim();
    if (!d) return false;
    const picked = new Date(`${d}T12:00:00`);
    if (Number.isNaN(picked.getTime())) return false;
    const threshold = new Date();
    threshold.setHours(0, 0, 0, 0);
    threshold.setDate(threshold.getDate() + 14);
    return picked < threshold;
  }, [field.value]);

  const pickedFriday = fridayOptions.includes(field.value ?? "");
  const otherOn = dateOtherMode || (Boolean(field.value) && !pickedFriday);

  return (
    <>
      <div className="min-w-0 space-y-1.5">
        <label htmlFor="meta-release-date" className={`block ${WIZARD_FIELD_LABEL_CLASS}`}>
          Дата выхода
        </label>
        <p className="text-[13px] leading-snug text-omf-graphite">
          Площадкам нужно время, поэтому не раньше {minReleaseDateLabel}
        </p>
        <div className="grid grid-cols-4 gap-2" role="group" aria-label="Дата выхода">
          {fridayOptions.map((ymd) => {
            const on = field.value === ymd && !dateOtherMode;
            return (
              <motion.button
                key={ymd}
                type="button"
                whileTap={{ scale: 0.95 }}
                aria-pressed={on}
                onClick={() => {
                  hapticMap.impactLight();
                  setDateOtherMode(false);
                  field.onChange(ymd);
                  field.onBlur();
                }}
                className={`omf-focus h-12 rounded-[14px] text-[14px] font-semibold transition-colors ${
                  on ? "text-omf-on-accent" : "bg-omf-surface text-omf-ink"
                }`}
                style={on ? { background: "var(--omf-accent-gradient)" } : undefined}
              >
                {formatShortDay(ymd)}
              </motion.button>
            );
          })}
          <motion.button
            type="button"
            whileTap={{ scale: 0.95 }}
            aria-pressed={otherOn}
            onClick={() => {
              setDateOtherMode(true);
              // Колесо с датами открывается тем же листом, что и раньше.
              document.getElementById("meta-release-date")?.click();
            }}
            className={`omf-focus h-12 rounded-[14px] text-[14px] font-semibold transition-colors ${
              otherOn ? "text-omf-on-accent" : "bg-omf-surface text-omf-ink"
            }`}
            style={otherOn ? { background: "var(--omf-accent-gradient)" } : undefined}
          >
            Другая
          </motion.button>
        </div>
        <div className={otherOn ? "pt-1" : "hidden"}>
          <WheelDatePicker
            id="meta-release-date"
            title="Дата выхода"
            hint={`Не раньше ${minReleaseDateLabel}: площадкам нужно время на модерацию`}
            value={field.value}
            min={minReleaseDate}
            onChange={(v) => field.onChange(v)}
            onBlur={field.onBlur}
            className={`${GLASS_DATE_WRAP_BASE} ${borderForDateWrap(
              Boolean(fieldState.error),
              fieldState.isTouched,
              fieldState.isDirty
            )}`}
          />
        </div>
        <FormFieldError message={fieldState.error?.message} />
      </div>
      {isEarlyReleaseDate && (
        <p className="text-[12.5px] leading-snug text-omf-yellow">
          Раньше чем через 2 недели меньше шансов попасть в редакционные плейлисты.
        </p>
      )}
    </>
  );
}
