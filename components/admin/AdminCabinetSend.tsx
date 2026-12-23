"use client";

import { useCallback, useState } from "react";
import { ExternalLink, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { sendReleaseToCabinet, type CabinetSendResult } from "@/features/admin/actions";
import { triggerHaptic } from "@/lib/telegram";

/** Черновик релиза в кабинете TAF: поля и файлы. «Отправить в дистрибуцию» админ нажимает сам в кабинете. */
export function AdminCabinetSend({ releaseId }: { releaseId: string }) {
  const [progress, setProgress] = useState<string | null>(null);
  const [result, setResult] = useState<CabinetSendResult | null>(null);

  const onSend = useCallback(async () => {
    setProgress("Передаём в кабинет…");
    try {
      const res = await sendReleaseToCabinet(releaseId, (uploaded, total) =>
        setProgress(`Файлы: ${uploaded} из ${total}…`)
      );
      setResult(res);
      triggerHaptic("success");
      toast.success("Черновик в кабинете готов");
    } catch (e) {
      triggerHaptic("error");
      toast.error(e instanceof Error ? e.message : "Не удалось передать в кабинет");
    } finally {
      setProgress(null);
    }
  }, [releaseId]);

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => void onSend()}
        disabled={progress != null}
        className="omf-btn-ink w-full gap-2 text-[15px] disabled:opacity-50"
      >
        {progress ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
        {progress ?? "Черновик в кабинет TAF"}
      </button>
      {result ? (
        <div className="space-y-1.5 text-[13px] leading-relaxed">
          <p className="text-omf-green">Черновик в кабинете, файлы загружены.</p>
          {result.warnings.length > 0 ? (
            <p className="text-omf-graphite">Проверь там: {result.warnings.join("; ")}.</p>
          ) : null}
          <a
            href={result.url}
            target="_blank"
            rel="noopener noreferrer"
            className="omf-focus inline-flex items-center gap-1.5 text-omf-ink underline"
          >
            Открыть кабинет <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      ) : (
        <p className="text-[13px] leading-relaxed text-omf-faint">
          Поля, обложка и WAV уйдут в черновик. В дистрибуцию отправляешь сам.
        </p>
      )}
    </div>
  );
}
