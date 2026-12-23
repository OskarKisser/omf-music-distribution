import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";

type Props = {
  draftId: string | null;
  /** Оба вызываются после анимации закрытия. */
  onContinue: (draftId: string) => void;
  onDismiss: () => void;
};

/** «У тебя есть незавершённый релиз»: продолжить черновик или начать новый. */
export function DraftOfferBanner({ draftId, onContinue, onDismiss }: Props) {
  const [visible, setVisible] = useState(true);
  const continueIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (draftId) setVisible(true);
  }, [draftId]);

  return (
    <AnimatePresence
      mode="popLayout"
      onExitComplete={() => {
        const id = continueIdRef.current;
        continueIdRef.current = null;
        if (id) onContinue(id);
        else onDismiss();
      }}
    >
      {draftId && visible && (
        <motion.div
          key="draft-offer-banner"
          layout
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          className="glass-card px-4 py-4 text-[14px] leading-relaxed"
        >
          <p className="text-[16px] font-bold tracking-tight text-omf-ink">У тебя есть незавершённый релиз</p>
          <p className="mt-1 text-omf-graphite">
            Продолжить с того места, где остановился, или начать новый?
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                continueIdRef.current = draftId;
                setVisible(false);
              }}
              className="omf-btn-primary min-h-[44px] px-4 text-[14px]"
            >
              Продолжить
            </button>
            <button
              type="button"
              onClick={() => {
                try {
                  sessionStorage.setItem("omf_skip_draft_prompt", "1");
                } catch {
                  /* ignore */
                }
                continueIdRef.current = null;
                setVisible(false);
              }}
              className="omf-btn-secondary min-h-[44px] px-4 text-[14px]"
            >
              Начать новый
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
