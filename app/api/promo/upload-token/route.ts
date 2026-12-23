import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { z } from "zod";
import {
  PROMO_COVER_TYPES,
  PROMO_LIMITS,
  PROMO_TRACK_TYPES,
  promoUploadPathname
} from "@/lib/promo/order";
import { loadOwnedPromoOrder, requirePromoActor } from "@/lib/promo/owner.server";
import { isActorWithinLimit, TOO_MANY_REQUESTS } from "@/lib/api/actor-rate-limit";

export const runtime = "nodejs";

const payloadSchema = z.object({
  orderId: z.number().int().positive(),
  kind: z.enum(["cover", "track"])
});

/**
 * Токен прямой загрузки обложки или трека из Mini App в Vercel Blob (файл идёт мимо функции, wav до ~150 МБ).
 * Токен привязан к пути заказа, типу и размеру. Blob добавляет к имени случайный суффикс,
 * так что адрес файла нельзя угадать; клиент получает его только через свои заказы.
 */
export async function POST(request: NextRequest): Promise<Response> {
  let body: HandleUploadBody;
  try {
    body = (await request.json()) as HandleUploadBody;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }

  try {
    const result = await handleUpload({
      request,
      body,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        const ctx = await requirePromoActor(request);
        if (!ctx.ok) throw new Error("Unauthorized");
        if (!(await isActorWithinLimit(ctx.actor, "file-upload"))) throw new Error(TOO_MANY_REQUESTS);

        let raw: unknown = null;
        try {
          raw = JSON.parse(clientPayload ?? "{}");
        } catch {
          raw = null;
        }
        const parsed = payloadSchema.safeParse(raw);
        if (!parsed.success) throw new Error("Некорректные параметры загрузки.");
        const { orderId, kind } = parsed.data;

        const loaded = await loadOwnedPromoOrder(ctx, String(orderId));
        if (!loaded.ok) throw new Error("Нет доступа к заказу.");
        if (loaded.order.status !== "draft") throw new Error("Файлы можно менять только до оформления заказа.");

        const types = kind === "cover" ? PROMO_COVER_TYPES : PROMO_TRACK_TYPES;
        const ext = pathname.split(".").pop()?.toLowerCase() ?? "";
        if (!Object.values(types).includes(ext) || pathname !== promoUploadPathname(orderId, kind, ext)) {
          throw new Error("Недопустимый путь файла.");
        }

        return {
          allowedContentTypes: Object.keys(types),
          maximumSizeInBytes: kind === "cover" ? PROMO_LIMITS.maxCoverBytes : PROMO_LIMITS.maxTrackBytes,
          addRandomSuffix: true
        };
      }
    });
    return NextResponse.json(result);
  } catch (e) {
    const message = e instanceof Error ? e.message : "Не удалось подготовить загрузку.";
    console.error("[promo/upload-token]", message);
    return NextResponse.json({ ok: false, error: message }, { status: message === "Unauthorized" ? 401 : 400 });
  }
}
