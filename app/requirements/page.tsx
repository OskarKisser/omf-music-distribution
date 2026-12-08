"use client";

import { Suspense, useCallback, useState } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { AuthGuard } from "@/components/AuthGuard";
import { ScreenHeader } from "@/components/ScreenHeader";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { hapticMap } from "@/lib/haptic-map";
import { LibraryWebAside } from "@/components/library/LibraryWebAside";
import { parseFaqTopic } from "@/lib/faq-topics";

// Отдельные чанки: аватар бота (тяжёлая библиотека) и форма отзыва (нужна только в открытом листе).
// Аватар по-прежнему рендерится на сервере, так что вид страницы не меняется.
const BotAvatar = dynamic(() => import("bot-avatars").then((m) => m.BotAvatar), {
  loading: () => <span className="inline-block h-11 w-11" aria-hidden />
});
const FeedbackCard = dynamic(() => import("@/components/FeedbackCard").then((m) => m.FeedbackCard));

function FaqWithTopic({ onWrite }: { onWrite: () => void }) {
  const topic = parseFaqTopic(useSearchParams().get("topic"));
  return <LibraryWebAside openTopic={topic} onWrite={onWrite} />;
}

export default function RequirementsPage() {
  const [writeOpen, setWriteOpen] = useState(false);
  const closeWrite = useCallback(() => setWriteOpen(false), []);
  const openWrite = useCallback(() => {
    hapticMap.impactLight();
    setWriteOpen(true);
  }, []);
  return (
    <AuthGuard>
      <div className="mx-auto min-h-app w-full max-w-lg px-1 pb-40 pt-6 text-omf-ink">
        <ScreenHeader
          title="Помощь"
          action={<BotAvatar type="blob" color="#f08a6c" size={44} aria-label="Бот-помощник" />}
        />
        <Suspense fallback={<LibraryWebAside onWrite={openWrite} />}>
          <FaqWithTopic onWrite={openWrite} />
        </Suspense>
      </div>
      <BottomSheet
        open={writeOpen}
        onClose={closeWrite}
        header={(titleId) => (
          <div>
            <p id={titleId} className="text-[17px] font-semibold text-omf-ink">
              Написать нам
            </p>
            <p className="text-[12.5px] text-omf-graphite">Сообщение увидит команда omf</p>
          </div>
        )}
      >
        <FeedbackCard bare />
      </BottomSheet>
    </AuthGuard>
  );
}
