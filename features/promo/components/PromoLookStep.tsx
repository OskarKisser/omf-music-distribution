"use client";

import { Plus } from "lucide-react";
import { FieldLabel, PromoMock, Segmented } from "@/features/promo/components/PromoParts";
import { MOOD_INFO, STYLE_INFO } from "@/features/promo/labels";
import type { PromoPreview } from "@/features/promo/wizard";
import { WIZARD_INPUT_CLASS } from "@/lib/glass-form-classes";
import { PROMO_LIMITS, type PromoMood, type PromoStyle, type PromoTagKind } from "@/lib/promo/order";
import { cn } from "@/lib/utils";

type Props = {
  preview: PromoPreview;
  exampleUrl: string | undefined;
  tagKind: PromoTagKind | null;
  tagDate: string;
  artistBelow: boolean | null;
  comment: string;
  showComment: boolean;
  setStyle: (value: PromoStyle) => void;
  setMood: (value: PromoMood) => void;
  setArtist: (value: string) => void;
  setTitle: (value: string) => void;
  setTagKind: (value: PromoTagKind) => void;
  setTagDate: (value: string) => void;
  setArtistBelow: (value: boolean) => void;
  setComment: (value: string) => void;
  setShowComment: (value: boolean) => void;
};

/** Шаг 2: стиль, настроение и тексты в ролике. */
export function PromoLookStep({
  preview,
  exampleUrl,
  tagKind,
  tagDate,
  artistBelow,
  comment,
  showComment,
  setStyle,
  setMood,
  setArtist,
  setTitle,
  setTagKind,
  setTagDate,
  setArtistBelow,
  setComment,
  setShowComment
}: Props) {
  const { style, mood, artist, title } = preview;
  return (
    <section className="flex flex-col gap-5">
      <div className="flex gap-4">
        <PromoMock {...preview} className="w-[40%] max-w-[170px] shrink-0" />
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <div>
            <FieldLabel>Стиль</FieldLabel>
            <Segmented
              label="Стиль"
              value={style}
              onChange={setStyle}
              options={[
                ["story", STYLE_INFO.story.title],
                ["card", STYLE_INFO.card.title]
              ]}
            />
            {style ? <p className="mt-1.5 text-[12px] leading-snug text-omf-graphite">{STYLE_INFO[style].text}</p> : null}
          </div>
          <div>
            <FieldLabel>Настроение</FieldLabel>
            <Segmented
              label="Настроение"
              value={mood}
              onChange={setMood}
              options={[
                ["energetic", "Энергия"],
                ["lyrical", "Лирика"]
              ]}
            />
            {mood ? <p className="mt-1.5 text-[12px] leading-snug text-omf-graphite">{MOOD_INFO[mood].text}</p> : null}
          </div>
          {exampleUrl ? (
            <a
              href={exampleUrl}
              target="_blank"
              rel="noreferrer"
              className="text-[13px] text-omf-ultra-text"
            >
              Смотреть пример →
            </a>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label>
          <FieldLabel>Ник артиста</FieldLabel>
          <input
            className={WIZARD_INPUT_CLASS}
            value={artist}
            maxLength={PROMO_LIMITS.maxArtist}
            placeholder="Как в ролике"
            onChange={(e) => setArtist(e.target.value)}
            autoComplete="off"
          />
        </label>
        <label>
          <FieldLabel>Название</FieldLabel>
          <input
            className={WIZARD_INPUT_CLASS}
            value={title}
            maxLength={PROMO_LIMITS.maxTitle}
            placeholder="Как в ролике"
            onChange={(e) => setTitle(e.target.value)}
            autoComplete="off"
          />
        </label>
      </div>
      <p className="-mt-3 text-[12px] text-omf-faint">Пишите как в ролике: регистр и буквы сохраняем.</p>

      <div>
        <FieldLabel>Подпись</FieldLabel>
        <Segmented
          label="Подпись"
          value={tagKind}
          onChange={setTagKind}
          options={[
            ["out_now", "OUT NOW"],
            ["date", "Дата"],
            ["none", "Без"]
          ]}
        />
        {tagKind === "date" ? (
          <input
            className={cn(WIZARD_INPUT_CLASS, "mt-2")}
            value={tagDate}
            inputMode="decimal"
            placeholder="ДД.ММ, например 12.12"
            maxLength={5}
            onChange={(e) => setTagDate(e.target.value.replace(/[^\d.]/g, ""))}
          />
        ) : null}
      </div>

      <div>
        <FieldLabel>Что сверху</FieldLabel>
        <Segmented
          label="Порядок ника и названия"
          value={artistBelow}
          onChange={setArtistBelow}
          options={[
            [false, "Ник"],
            [true, "Название"]
          ]}
        />
      </div>

      {showComment ? (
        <label>
          <FieldLabel aside={`${comment.length} / ${PROMO_LIMITS.maxComment}`}>Комментарий</FieldLabel>
          <textarea
            className={cn(WIZARD_INPUT_CLASS, "min-h-[96px] resize-none py-3")}
            value={comment}
            maxLength={PROMO_LIMITS.maxComment}
            placeholder="Что важно на обложке, где в треке главный момент"
            onChange={(e) => setComment(e.target.value)}
          />
        </label>
      ) : (
        <button
          type="button"
          className="omf-focus -mt-1 flex w-fit items-center gap-1 text-[14px] text-omf-ultra-text"
          onClick={() => setShowComment(true)}
        >
          <Plus className="h-4 w-4" aria-hidden /> Комментарий для монтажёра
        </button>
      )}
    </section>
  );
}
