import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { del, head } from "@vercel/blob";
import { z } from "zod";
import { readImageSize } from "@/lib/promo/image-size";
import { PROMO_LIMITS, isPromoUploadPathname, promoFileExt } from "@/lib/promo/order";
import { PROMO_ORDER_SELECT, loadOwnedPromoOrder, requirePromoActor } from "@/lib/promo/owner.server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Params = { params: { orderId: string } };

const bodySchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("cover"),
    url: z.string().url(),
    filename: z.string().max(255),
    width: z.number().int().positive().optional(),
    height: z.number().int().positive().optional()
  }),
  z.object({
    kind: z.literal("track"),
    url: z.string().url(),
    filename: z.string().max(255),
    /** Длительность считает браузер (wav и mp3); сервер файл не декодирует. */
    durationSec: z.number().positive().max(3 * 60 * 60)
  })
]);

/** Принимаем только https-адреса публичного хранилища Vercel Blob. */
function isBlobStoreUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && u.hostname.toLowerCase().endsWith(".public.blob.vercel-storage.com");
  } catch {
    return false;
  }
}

/** Первые байты обложки (там размер картинки), без скачивания всего файла. */
async function fetchHeadBytes(url: string): Promise<Uint8Array | null> {
  try {
    const res = await fetch(url, { headers: { Range: "bytes=0-262143" }, cache: "no-store", redirect: "manual" });
    if (!res.ok) return null;
    return new Uint8Array(await res.arrayBuffer());
  } catch {
    return null;
  }
}

async function dropBlob(url: string | null | undefined): Promise<void> {
  if (!url) return;
  try {
    await del(url);
  } catch (e) {
    console.error("[promo/file] delete blob:", e instanceof Error ? e.message : e);
  }
}

/**
 * Привязать к черновику файл, который клиент уже загрузил в Blob.
 * Сервер сам проверяет путь, размер и тип файла по хранилищу и размер обложки по её байтам.
 */
export async function POST(request: NextRequest, { params }: Params): Promise<Response> {
  const ctx = await requirePromoActor(request);
  if (!ctx.ok) return ctx.response;
  const loaded = await loadOwnedPromoOrder(ctx, params.orderId);
  if (!loaded.ok) return loaded.response;
  const order = loaded.order;
  if (order.status !== "draft") {
    return NextResponse.json({ ok: false, error: "Файлы можно менять только до оформления заказа." }, { status: 409 });
  }

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Некорректные данные файла." }, { status: 400 });
  const body = parsed.data;

  if (!isBlobStoreUrl(body.url)) {
    return NextResponse.json({ ok: false, error: "Файл не относится к этому заказу." }, { status: 403 });
  }
  // Дальше работаем только с адресом, который вернуло хранилище, а не с присланным клиентом.
  let meta: { url: string; pathname: string; size: number; contentType: string };
  try {
    meta = await head(body.url);
  } catch {
    return NextResponse.json({ ok: false, error: "Файл не найден в хранилище. Загрузите ещё раз." }, { status: 400 });
  }
  if (!isBlobStoreUrl(meta.url)) {
    return NextResponse.json({ ok: false, error: "Файл не относится к этому заказу." }, { status: 403 });
  }
  const fileUrl = meta.url;
  if (!isPromoUploadPathname(meta.pathname, order.id, body.kind)) {
    return NextResponse.json({ ok: false, error: "Файл не относится к этому заказу." }, { status: 403 });
  }
  const mime = meta.contentType.split(";")[0].trim().toLowerCase();
  if (!promoFileExt(body.kind, mime)) {
    await dropBlob(fileUrl);
    const want = body.kind === "cover" ? "JPG или PNG" : "WAV или MP3";
    return NextResponse.json({ ok: false, error: `Нужен файл ${want}.` }, { status: 400 });
  }

  let patch: Record<string, unknown>;
  if (body.kind === "cover") {
    const bytes = await fetchHeadBytes(fileUrl);
    const size = (bytes && readImageSize(bytes)) ?? (body.width && body.height ? { width: body.width, height: body.height } : null);
    if (!size) {
      await dropBlob(fileUrl);
      return NextResponse.json({ ok: false, error: "Не удалось прочитать обложку. Попробуйте другой файл." }, { status: 400 });
    }
    if (size.width !== size.height || size.width < PROMO_LIMITS.minCoverPx) {
      await dropBlob(fileUrl);
      return NextResponse.json(
        {
          ok: false,
          error: `Обложка ${size.width}×${size.height}. Нужен квадрат от ${PROMO_LIMITS.minCoverPx}×${PROMO_LIMITS.minCoverPx}, лучше 3000×3000.`
        },
        { status: 400 }
      );
    }
    patch = {
      cover_url: fileUrl,
      cover_filename: body.filename,
      cover_mime: mime,
      cover_bytes: meta.size,
      cover_width: size.width,
      cover_height: size.height
    };
  } else {
    patch = {
      track_url: fileUrl,
      track_filename: body.filename,
      track_mime: mime,
      track_bytes: meta.size,
      track_duration_sec: Math.round(body.durationSec * 100) / 100
    };
  }

  const { data: updated, error } = await ctx.admin
    .from("promo_orders")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("id", order.id)
    .eq("status", "draft")
    .select(PROMO_ORDER_SELECT)
    .maybeSingle();
  if (error || !updated) {
    console.error("[promo/file] update:", error?.message);
    return NextResponse.json({ ok: false, error: "Не удалось сохранить файл." }, { status: 500 });
  }

  // Прежний файл этого вида больше не нужен.
  const previous = body.kind === "cover" ? order.cover_url : order.track_url;
  if (previous && previous !== fileUrl) await dropBlob(previous);

  return NextResponse.json({ ok: true, order: updated });
}
