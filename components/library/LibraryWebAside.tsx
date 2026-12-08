"use client";

import { useEffect, useMemo, useState } from "react";
import { MessageCircle, Search } from "lucide-react";
import { motion } from "motion/react";
import { FAQ_ITEMS } from "@/components/library/faq-data";
import type { FaqTopicKey } from "@/lib/faq-topics";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { hapticMap } from "@/lib/haptic-map";
import { cn } from "@/lib/utils";

/** Частые вопросы — чипами над разделами, ведут сразу в нужный раздел. */
const POPULAR: { q: string; topic: FaqTopicKey }[] = [
  { q: "Почему вернули релиз?", topic: "moderation" },
  { q: "Какой формат аудио?", topic: "audio" },
  { q: "Когда выйдет трек?", topic: "release-date" }
];

/**
 * Контент страницы «Помощь» (/requirements): фактические правила OMF, а не общие шаблоны.
 * Разделы — плитками, ответ открывается листом снизу. При поиске — список совпадений с раскрытием.
 */
export function LibraryWebAside({ openTopic, onWrite }: { openTopic?: FaqTopicKey | null; onWrite?: () => void } = {}) {
  const [query, setQuery] = useState("");
  const [topic, setTopic] = useState<FaqTopicKey | null>(null);

  /** Переход из «Почему вернули» (?topic=…): сразу открываем нужный раздел. */
  useEffect(() => {
    if (openTopic) setTopic(openTopic);
  }, [openTopic]);

  const normalizedQuery = query.trim().toLocaleLowerCase("ru-RU");

  const filteredItems = useMemo(() => {
    if (!normalizedQuery) return FAQ_ITEMS;
    return FAQ_ITEMS.filter((item) => {
      const haystack = `${item.title} ${item.searchText}`.toLocaleLowerCase("ru-RU");
      return haystack.includes(normalizedQuery);
    });
  }, [normalizedQuery]);

  const openItem = FAQ_ITEMS.find((i) => i.id === topic) ?? null;
  const open = (id: FaqTopicKey) => {
    hapticMap.impactLight();
    setTopic(id);
  };

  return (
    <div className="space-y-4">
      <label className="flex min-h-[48px] items-center gap-2 rounded-[14px] bg-omf-surface px-3.5 text-omf-faint focus-within:ring-2 focus-within:ring-[var(--omf-ultra)]">
        <Search className="h-[18px] w-[18px] shrink-0" aria-hidden />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Аудио, обложка, сроки…"
          aria-label="Поиск по вопросам"
          className="w-full bg-transparent text-[16px] text-omf-ink outline-none placeholder:text-omf-faint"
        />
      </label>

      {normalizedQuery ? (
        <>
          <Accordion type="multiple" className={cn("omf-card overflow-hidden px-4", !filteredItems.length && "hidden")}>
            {filteredItems.map((item) => {
              const Icon = item.icon;
              return (
                <AccordionItem key={item.id} id={`faq-${item.id}`} value={item.id} className="border-b border-[var(--omf-line)] last:border-b-0">
                  <AccordionTrigger className="px-0 py-4 text-left text-[17px] font-bold tracking-[-0.01em] text-omf-ink hover:no-underline">
                    <span className="mr-3 inline-flex items-center gap-3">
                      <Icon className={cn("h-[18px] w-[18px] shrink-0", item.iconClassName)} aria-hidden />
                      <span>{item.title}</span>
                    </span>
                  </AccordionTrigger>
                  <AccordionContent className="pb-5 pl-[30px] text-[15px] text-omf-graphite">{item.content}</AccordionContent>
                </AccordionItem>
              );
            })}
          </Accordion>
          {!filteredItems.length && <p className="text-[15px] text-omf-graphite">Ничего не нашлось. Попробуй другое слово.</p>}
        </>
      ) : (
        <>
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {POPULAR.map((p) => (
              <button
                key={p.q}
                type="button"
                onClick={() => open(p.topic)}
                className="omf-focus shrink-0 rounded-full border border-[var(--omf-line-strong)] px-3.5 py-2 text-[14px] text-omf-ink"
              >
                {p.q}
              </button>
            ))}
          </div>

          <ul className="grid grid-cols-2 gap-2.5">
            {FAQ_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.id} id={`faq-${item.id}`} className="min-w-0">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    onClick={() => open(item.id)}
                    aria-haspopup="dialog"
                    className="omf-focus omf-card flex h-[92px] w-full flex-col justify-between p-3.5 text-left"
                  >
                    <Icon className="h-5 w-5 text-omf-ultra-text" aria-hidden />
                    <span className="text-[15px] font-semibold leading-tight text-omf-ink">{item.title}</span>
                  </motion.button>
                </li>
              );
            })}
            {onWrite ? (
              <li className="min-w-0">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  onClick={onWrite}
                  aria-haspopup="dialog"
                  className="omf-focus flex h-[92px] w-full flex-col justify-between rounded-[22px] p-3.5 text-left text-omf-on-accent"
                  style={{ background: "var(--omf-accent-gradient)" }}
                >
                  <MessageCircle className="h-5 w-5" aria-hidden />
                  <span className="text-[15px] font-semibold leading-tight">Написать нам</span>
                </motion.button>
              </li>
            ) : null}
          </ul>
        </>
      )}

      <p className="text-[13px] leading-relaxed text-omf-faint">
        Правила площадок иногда меняются. Если случай нестандартный (сборник, кавер, сложные права),
        напиши в поддержку до отправки релиза.
      </p>

      <BottomSheet
        open={openItem != null}
        onClose={() => setTopic(null)}
        header={(titleId) =>
          openItem ? (
            <h2 id={titleId} className="text-[18px] font-bold tracking-tight text-omf-ink">
              {openItem.title}
            </h2>
          ) : null
        }
      >
        {openItem ? <div className="text-[15px] leading-relaxed text-omf-graphite">{openItem.content}</div> : null}
      </BottomSheet>
    </div>
  );
}
