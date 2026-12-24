import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAdminSupabaseClient } from "@/lib/admin-release-api-guard";
import { getTelegramAuthContextFromRequest } from "@/lib/api/with-telegram-auth";
import { cabinetCredentials, openCabinetForReading } from "@/lib/server/taf-cabinet";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const inputSchema = z.object({
  kind: z.enum(["published", "releases"]),
  id: z.string().regex(/^[A-Za-z0-9-]{1,40}$/)
});

/** Обложка из кабинета TAF по подписанной ссылке: `<img>` не шлёт заголовков, а кабинет просит вход. */
export async function GET(request: NextRequest): Promise<Response> {
  const guard = await requireAdminSupabaseClient(request, getTelegramAuthContextFromRequest(request));
  if (!guard.ok) return guard.response;
  const parsed = inputSchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  const credentials = cabinetCredentials();
  if (!parsed.success || !credentials) return new NextResponse(null, { status: 404 });

  try {
    const { kind, id } = parsed.data;
    const cover =
      (await (await openCabinetForReading(credentials)).cover(kind, id)) ??
      (await (await openCabinetForReading(credentials, true)).cover(kind, id));
    if (!cover) return new NextResponse(null, { status: 404 });
    return new NextResponse(cover.body, {
      headers: {
        "Content-Type": cover.headers.get("content-type") ?? "image/jpeg",
        "Cache-Control": "private, max-age=604800",
        "X-Content-Type-Options": "nosniff"
      }
    });
  } catch (e: unknown) {
    console.error("[admin/taf-releases/cover]", e instanceof Error ? e.message : "failed");
    return new NextResponse(null, { status: 502 });
  }
}
