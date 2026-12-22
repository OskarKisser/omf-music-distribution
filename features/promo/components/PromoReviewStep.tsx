import type { PromoCatalog } from "@/features/promo/api";
import { PromoMock } from "@/features/promo/components/PromoParts";
import { MOOD_INFO, STYLE_INFO, formatRub } from "@/features/promo/labels";
import type { ParsedSnippet, PromoPreview } from "@/features/promo/wizard";
import { formatMinSec, promoOrderPrice } from "@/lib/promo/order";

type Props = {
  preview: PromoPreview;
  snippets: ParsedSnippet[];
  comment: string;
  settings: PromoCatalog["settings"] | undefined;
};

/** Шаг 3: проверка заказа и цена. */
export function PromoReviewStep({ preview, snippets, comment, settings }: Props) {
  const { style, mood, coverUrl: coverSrc } = preview;
  const validSnippetCount = snippets.filter((s) => !s.err).length;
  return (
    <section className="flex flex-col items-center">
      <div className="relative flex w-full justify-center py-2">
        <div
          aria-hidden
          className="absolute inset-x-10 top-10 bottom-4 rounded-full opacity-40 blur-3xl"
          style={{
            background: coverSrc ? `center / cover url(${JSON.stringify(coverSrc)})` : "var(--omf-accent-soft)"
          }}
        />
        {snippets.length > 1 ? (
          <PromoMock {...preview} className="absolute top-2 w-[44%] max-w-[200px] translate-x-[22%] rotate-[6deg] opacity-70" />
        ) : null}
        <PromoMock {...preview} className="relative w-[48%] max-w-[210px] -rotate-[2deg]" />
      </div>

      <p className="mt-6 text-center text-[13px] text-omf-graphite">
        {style ? STYLE_INFO[style].title : ""} · {mood ? MOOD_INFO[mood].title : ""} · {validSnippetCount}{" "}
        {validSnippetCount === 1 ? "ролик" : validSnippetCount < 5 ? "ролика" : "роликов"}
      </p>
      <div className="mt-3 flex flex-wrap justify-center gap-1.5">
        {snippets.map((p, i) => (
          <span key={i} className="glass rounded-full px-3 py-1 text-[13px] tabular-nums">
            {formatMinSec(p.startSec ?? 0)}–{formatMinSec(p.endSec ?? 0)}
          </span>
        ))}
      </div>
      {comment.trim() ? (
        <p className="mt-3 max-w-full break-words text-center text-[13px] text-omf-graphite">«{comment.trim()}»</p>
      ) : null}

      {settings && settings.price_rub > 0 ? (
        <div className="glass-card mt-6 w-full px-4 py-3.5">
          <div className="flex items-baseline justify-between">
            <span className="text-[14px] text-omf-graphite">
              {settings.price_mode === "per_video" ? `${validSnippetCount} × ${formatRub(settings.price_rub)}` : "За заказ"}
            </span>
            <span className="text-[26px] font-bold tracking-[-0.03em]">
              {formatRub(promoOrderPrice(settings.price_rub, settings.price_mode, validSnippetCount))}
            </span>
          </div>
          <p className="mt-1 text-[12.5px] text-omf-graphite">Оплата лично у менеджера после оформления.</p>
        </div>
      ) : null}
    </section>
  );
}
