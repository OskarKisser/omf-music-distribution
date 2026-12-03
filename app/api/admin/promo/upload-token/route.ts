import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { z } from "zod";
import { requirePromoAdmin } from "@/lib/promo/admin-guard.server";

export const runtime = "nodejs";

const payloadSchema = z.object({ kind: z.enum(["example_video", "example_poster"]) });

const RULES = {
  example_video: { re: /^promo\/examples\/video\.mp4$/, types: ["video/mp4"], max: 160 * 1024 * 1024 },
  example_poster: { re: /^promo\/examples\/poster\.(jpg|png)$/, types: ["image/jpeg", "image/png"], max: 10 * 1024 * 1024 }
} as const;

/** Токен прямой загрузки файлов админа в Vercel Blob (примеры для галереи). */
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
        const guard = await requirePromoAdmin(request);
        if (!guard.ok) throw new Error("Forbidden");
        let raw: unknown = null;
        try {
          raw = JSON.parse(clientPayload ?? "{}");
        } catch {
          raw = null;
        }
        const parsed = payloadSchema.safeParse(raw);
        if (!parsed.success) throw new Error("Некорректные параметры загрузки.");
        const rule = RULES[parsed.data.kind];
        if (!rule.re.test(pathname)) throw new Error("Недопустимый путь файла.");
        return { allowedContentTypes: [...rule.types], maximumSizeInBytes: rule.max, addRandomSuffix: true };
      }
    });
    return NextResponse.json(result);
  } catch (e) {
    const message = e instanceof Error ? e.message : "Не удалось подготовить загрузку.";
    console.error("[admin/promo/upload-token]", message);
    return NextResponse.json({ ok: false, error: message }, { status: message === "Forbidden" ? 403 : 400 });
  }
}
