import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import JSZip from "jszip";
import { z } from "zod";
import type { AdminReleaseRow } from "@/lib/admin-release-metadata";
import { requireAdminSupabaseClient } from "@/lib/admin-release-api-guard";
import { getTelegramAuthContextFromRequest } from "@/lib/api/with-telegram-auth";
import type { ReleaseTrackRow } from "@/repositories/releases/types";
import {
  contentDispositionAttachment,
  downloadStorageObjectBytes
} from "@/lib/supabase-storage-download";
import { buildReleaseBundleEntries, releaseBundleFilename } from "@/lib/release-bundle";
import { ensureWavBitDepthForDelivery } from "@/lib/wav-bit-depth";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const paramsSchema = z.object({
  releaseId: z.string().uuid()
});

async function handleBundle(
  request: NextRequest,
  routeContext: { params: Promise<{ releaseId: string }> }
): Promise<Response> {
  const guard = await requireAdminSupabaseClient(
    request,
    getTelegramAuthContextFromRequest(request)
  );
  if (!guard.ok) return guard.response;

  const parsedParams = paramsSchema.safeParse((await routeContext.params));
  if (!parsedParams.success) {
    return NextResponse.json({ ok: false, error: "Некорректный ID релиза." }, { status: 400 });
  }

  const { releaseId } = parsedParams.data;

  const { data: row, error: loadErr } = await guard.supabase
    .from("releases")
    .select("*")
    .eq("id", releaseId)
    .maybeSingle();

  if (loadErr) {
    console.error("[admin/releases/bundle] load:", loadErr.message);
    return NextResponse.json({ ok: false, error: "Не удалось загрузить релиз." }, { status: 500 });
  }

  if (!row) {
    return NextResponse.json({ ok: false, error: "Релиз не найден." }, { status: 404 });
  }

  const { data: trackRows, error: tracksErr } = await guard.supabase
    .from("tracks")
    .select("*")
    .eq("release_id", releaseId)
    .order("index", { ascending: true });

  if (tracksErr) {
    console.error("[admin/releases/bundle] tracks:", tracksErr.message);
    return NextResponse.json({ ok: false, error: "Не удалось загрузить треки." }, { status: 500 });
  }

  const tracks = (trackRows ?? []) as ReleaseTrackRow[];
  const release = row as AdminReleaseRow;
  const zip = new JSZip();

  try {
    for (const entry of buildReleaseBundleEntries(release, tracks)) {
      if (entry.kind === "text") {
        zip.file(entry.name, entry.content);
        continue;
      }
      const { data } = await downloadStorageObjectBytes(guard.supabase, entry.url);
      zip.file(entry.name, new Uint8Array(entry.kind === "audio" ? ensureWavBitDepthForDelivery(data) : data));
    }

    // Без сжатия и потоком: WAV почти не жмётся, а второй альбом целиком в память может не влезть.
    const out = new Readable().wrap(zip.generateNodeStream({ compression: "STORE" }));
    return new NextResponse(Readable.toWeb(out) as ReadableStream, {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": contentDispositionAttachment(releaseBundleFilename(release)),
        "Cache-Control": "no-store"
      }
    });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "Bundle failed";
    console.error("[admin/releases/bundle]", msg);
    return NextResponse.json({ ok: false, error: msg }, { status: 502 });
  }
}

export async function GET(
  request: NextRequest,
  routeContext: { params: Promise<{ releaseId: string }> }
): Promise<Response> {
  return handleBundle(request, routeContext);
}
