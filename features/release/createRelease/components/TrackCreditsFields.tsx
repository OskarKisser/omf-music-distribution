"use client";

import { useId, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import type { FieldErrors, UseFormRegister } from "react-hook-form";
import { FormFieldError } from "@/components/FormFieldError";
import { MetadataSelectField } from "@/features/release/createRelease/components/MetadataSelectField";
import { useCreateReleaseDraftStore } from "@/features/release/createRelease/store";
import type { CreateTracks } from "@/features/release/createRelease/types";
import { WIZARD_FIELD_LABEL_CLASS, WIZARD_INPUT_CLASS } from "@/lib/glass-form-classes";
import { LICENSE_TYPE_LABELS, LICENSE_TYPE_VALUES } from "@/lib/release-rights";
import type { TrackCreditsForm } from "@/lib/track-credits";

/** EP и альбом: ФИО, бит и отрывок трека, если они не такие, как в паспорте. По умолчанию свёрнуто. */
export function TrackCreditsFields({
  index,
  register,
  errors,
  values
}: {
  index: number;
  register: UseFormRegister<CreateTracks>;
  errors?: FieldErrors<TrackCreditsForm>;
  values?: Partial<TrackCreditsForm>;
}) {
  const [toggled, setToggled] = useState<boolean | null>(null);
  const id = useId();
  const metadata = useCreateReleaseDraftStore((s) => s.metadata);
  const filled = Object.values(values ?? {}).some((v) => v?.trim());
  // Поле с ошибкой нельзя прятать: кнопка «Дальше» была бы серой без объяснения.
  const open = Boolean(errors) || (toggled ?? filled);

  const field = (name: "authorFullName" | "musicAuthor" | "tiktokStart", label: string, inherited: string | undefined) => (
    <div className="min-w-0">
      <label htmlFor={`${id}-${name}`} className={`mb-1.5 block ${WIZARD_FIELD_LABEL_CLASS}`}>
        {label}
      </label>
      <input
        id={`${id}-${name}`}
        {...register(`tracks.${index}.credits.${name}` as const)}
        placeholder={inherited?.trim() || "Как в паспорте"}
        autoComplete="off"
        className={WIZARD_INPUT_CLASS}
      />
      <FormFieldError message={errors?.[name]?.message} />
    </div>
  );

  return (
    <div className="space-y-3 border-t border-omf-line pt-4">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setToggled(!open)}
        className="omf-focus flex w-full items-center justify-between gap-3 text-left text-[15px] text-omf-ink"
      >
        Другой бит, ФИО или отрывок
        {open ? (
          <ChevronUp className="h-4 w-4 shrink-0 text-omf-graphite" aria-hidden />
        ) : (
          <ChevronDown className="h-4 w-4 shrink-0 text-omf-graphite" aria-hidden />
        )}
      </button>
      {/* Поля остаются в форме и свёрнутыми: иначе введённое потерялось бы. */}
      <div className={open ? "space-y-3" : "hidden"}>
        <p className="text-[13px] leading-relaxed text-omf-graphite">
          Заполни только то, что у этого трека не так, как в паспорте. Пустые поля возьмём оттуда.
        </p>
        {field("musicAuthor", "Автор бита", metadata.musicAuthor)}
        <MetadataSelectField
          label="Условия бита"
          errorMessage={errors?.licenseType?.message}
          {...register(`tracks.${index}.credits.licenseType` as const)}
        >
          <option value="">Как в паспорте</option>
          {LICENSE_TYPE_VALUES.map((v) => (
            <option key={v} value={v}>
              {LICENSE_TYPE_LABELS[v]}
            </option>
          ))}
        </MetadataSelectField>
        {field("authorFullName", "ФИО артиста", metadata.authorFullName)}
        {field("tiktokStart", "Начало отрывка для TikTok", metadata.tiktokStart)}
      </div>
    </div>
  );
}
