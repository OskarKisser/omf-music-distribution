import type { LucideIcon } from "lucide-react";
import { Inbox } from "lucide-react";

/** Пустой раздел модерации: стеклянная карточка с иконкой, заголовком и одной строкой пояснения. */
export function AdminEmpty({ title, text, icon: Icon = Inbox }: { title: string; text: string; icon?: LucideIcon }) {
  return (
    <div className="glass-card flex items-start gap-3.5 px-4 py-4">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--omf-accent-soft)]">
        <Icon className="h-5 w-5 text-omf-ultra-text" aria-hidden />
      </span>
      <div className="min-w-0">
        <p className="text-[17px] font-bold tracking-tight">{title}</p>
        <p className="mt-1 text-[14px] leading-snug text-omf-graphite">{text}</p>
      </div>
    </div>
  );
}
