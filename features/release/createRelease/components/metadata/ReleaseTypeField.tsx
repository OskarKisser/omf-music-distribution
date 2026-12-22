import { motion } from "motion/react";
import { FormFieldError } from "@/components/FormFieldError";
import type { ReleaseType } from "@/lib/db-enums";
import { hapticMap } from "@/lib/haptic-map";

const RELEASE_TYPE_SEGMENTS: { value: ReleaseType; label: string }[] = [
  { value: "single", label: "Сингл" },
  { value: "ep", label: "EP" },
  { value: "album", label: "Альбом" }
];

type Props = {
  value: ReleaseType;
  onSelect: (value: ReleaseType) => void;
  errorMessage?: string;
};

export function ReleaseTypeField({ value, onSelect, errorMessage }: Props) {
  return (
    <div className="min-w-0">
      <div className="grid grid-cols-3 gap-1 rounded-full bg-omf-surface p-1" role="group" aria-label="Тип релиза">
        {RELEASE_TYPE_SEGMENTS.map(({ value: rt, label }) => {
          const active = value === rt;
          return (
            <motion.button
              key={rt}
              type="button"
              onClick={() => {
                hapticMap.impactLight();
                onSelect(rt);
              }}
              whileTap={{ scale: 0.96 }}
              aria-pressed={active}
              className={`omf-focus relative min-h-[40px] rounded-full text-[15px] font-semibold transition-colors duration-150 ${
                active ? "text-omf-ink" : "text-omf-graphite hover:text-omf-ink"
              }`}
            >
              {active ? (
                <motion.span
                  layoutId="meta-release-type"
                  className="absolute inset-0 rounded-full bg-omf-surface-2"
                  transition={{ type: "spring", stiffness: 500, damping: 40 }}
                />
              ) : null}
              <span className="relative">{label}</span>
            </motion.button>
          );
        })}
      </div>
      {value === "ep" ? (
        <p className="mt-2 text-[13px] text-omf-graphite">Мультисингл из двух треков тоже выпускаем как EP.</p>
      ) : null}
      <FormFieldError message={errorMessage} />
    </div>
  );
}
