import { Controller, type Control, type FieldPath } from "react-hook-form";
import { FormFieldError } from "@/components/FormFieldError";
import type { CreateMetadata } from "@/features/release/createRelease/types";
import { WIZARD_FIELD_LABEL_CLASS, WIZARD_INPUT_CLASS } from "@/lib/glass-form-classes";
import { borderForField } from "./field-borders";

type Props = {
  name: FieldPath<CreateMetadata>;
  control: Control<CreateMetadata>;
  label: string;
  placeholder: string;
  /** Подсветить поле жёлтым: значение допустимо, но не по правилам площадок. */
  warning?: boolean;
  hint?: string;
};

export function MetadataTextField({ name, control, label, placeholder, warning, hint }: Props) {
  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => (
        <div className="min-w-0 space-y-1.5">
          <label className={`block ${WIZARD_FIELD_LABEL_CLASS}`}>{label}</label>
          <input
            name={field.name}
            ref={field.ref}
            value={typeof field.value === "string" ? field.value : ""}
            onChange={(e) => field.onChange(e.target.value)}
            onBlur={field.onBlur}
            className={`${WIZARD_INPUT_CLASS} ${borderForField(
              Boolean(fieldState.error),
              fieldState.isTouched,
              fieldState.isDirty,
              warning
            )}`}
            placeholder={placeholder}
            autoComplete="off"
          />
          <FormFieldError message={fieldState.error?.message} />
          {hint ? <p className="text-[12px] leading-snug text-omf-faint">{hint}</p> : null}
        </div>
      )}
    />
  );
}
