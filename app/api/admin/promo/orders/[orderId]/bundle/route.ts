import { Readable } from "node:stream";
import type { ReadableStream as NodeWebReadableStream } from "node:stream/web";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import JSZip from "jszip";
import { buildPromoOrderJson, type PromoOrderRow, type PromoSnippetRow } from "@/lib/promo/order";
import { parsePromoOrderId, requirePromoAdmin } from "@/lib/promo/admin-guard.server";
import { PROMO_ORDER_SELECT } from "@/lib/promo/owner.server";
import { contentDispositionAttachment } from "@/lib/supabase-storage-download";
import { promoBundleFilename } from "@/lib/promo/bundle";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

type Params = { params: Promise<{ orderId: string }> };

/** Файл из хранилища потоком: wav до 150 МБ не держим в памяти целиком. */
async function openStream(url: string): Promise<Readable> {
  const res = await fetch(url, { cache: "no-store", redirect: "manual" });
  if (!res.ok || !res.body) throw new Error(`storage ${res.status}`);
  return Readable.fromWeb(res.body as unknown as NodeWebReadableStream<Uint8Array>);
}

/**
 * «Скачать заказ одним архивом»: cover.*, track.* и order.json.
 * Файлы кладём без сжатия и без конвертации, байт в байт; архив отдаём потоком.
 */
export async function GET(request: NextRequest, { params }: Params): Promise<Response> {
  const guard = await requirePromoAdmin(request);
  if (!guard.ok) return guard.response;
  const id = parsePromoOrderId((await params).orderId);
  if (!id) return NextResponse.json({ ok: false, error: "Некорректный номер заказа." }, { status: 400 });

  const [orderRes, snippetsRes] = await Promise.all([
    guard.supabase.from("promo_orders").select(PROMO_ORDER_SELECT).eq("id", id).maybeSingle(),
    guard.supabase.from("promo_snippets").select("idx, start_sec, end_sec").eq("order_id", id).order("idx")
  ]);
  if (orderRes.error) return NextResponse.json({ ok: false, error: "Не удалось загрузить заказ." }, { status: 500 });
  if (!orderRes.data) return NextResponse.json({ ok: false, error: "Заказ не найден." }, { status: 404 });
  const order = orderRes.data as unknown as PromoOrderRow;
  if (!order.cover_url || !order.track_url) {
    return NextResponse.json({ ok: false, error: "В заказе нет обложки или трека." }, { status: 409 });
  }

  const json = buildPromoOrderJson(order, (snippetsRes.data ?? []) as PromoSnippetRow[]);
  let cover: Readable;
  let track: Readable;
  try {
    [cover, track] = await Promise.all([openStream(order.cover_url), openStream(order.track_url)]);
  } catch (e) {
    console.error("[admin/promo/bundle] storage:", e instanceof Error ? e.message : e);
    return NextResponse.json({ ok: false, error: "Файлы заказа недоступны в хранилище." }, { status: 502 });
  }

  const zip = new JSZip();
  zip.file(json.cover_file, cover, { binary: true });
  zip.file(json.track_file, track, { binary: true });
  zip.file("order.json", `${JSON.stringify(json, null, 2)}\n`);

  const nodeStream = zip.generateNodeStream({ type: "nodebuffer", streamFiles: true, compression: "STORE" });
  const body = Readable.toWeb(nodeStream as unknown as Readable) as unknown as ReadableStream<Uint8Array>;

  return new Response(body, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": contentDispositionAttachment(promoBundleFilename(order)),
      "Cache-Control": "no-store"
    }
  });
}
