import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAdminSupabaseClient } from "@/lib/admin-release-api-guard";
import { getTelegramAuthContextFromRequest } from "@/lib/api/with-telegram-auth";
import { listPublicAudio, movePublicAudio } from "@/lib/server/move-public-audio";
import { isAudioBlobPrivate } from "@/lib/server/private-audio";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const bodySchema = z.object({ pathname: z.string().min(1).max(300) });

async function respond(
  admin: Parameters<typeof listPublicAudio>[0],
  run: (files: Awaited<ReturnType<typeof listPublicAudio>>) => Promise<Response>
): Promise<Response> {
  try {
    return await run(await listPublicAudio(admin));
  } catch (e) {
    const error = e instanceof Error ? e.message : "Не удалось перенести файл.";
    console.error("[admin/move-audio]", error);
    return NextResponse.json({ ok: false, error }, { status: 502 });
  }
}

type Guard = Awaited<ReturnType<typeof requireAdminSupabaseClient>>;

async function guardRequest(request: NextRequest): Promise<Guard> {
  const guard = await requireAdminSupabaseClient(request, getTelegramAuthContextFromRequest(request));
  if (guard.ok && !isAudioBlobPrivate()) {
    return { ok: false, response: NextResponse.json({ ok: false, error: "Приватное хранилище не включено." }, { status: 409 }) };
  }
  return guard;
}

/** Какие WAV ещё лежат в публичном хранилище. Ничего не меняет. */
export async function GET(request: NextRequest): Promise<Response> {
  const guard = await guardRequest(request);
  if (!guard.ok) return guard.response;
  return respond(guard.supabase, async (files) =>
    NextResponse.json({ ok: true, files: files.map(({ pathname, size, track }) => ({ pathname, size, track })) })
  );
}

/** Перенести один файл в приватное хранилище. Оригинал удаляется только после сверки копии. */
export async function POST(request: NextRequest): Promise<Response> {
  const guard = await guardRequest(request);
  if (!guard.ok) return guard.response;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Некорректный запрос." }, { status: 400 });
  return respond(guard.supabase, async (files) => {
    const file = files.find((f) => f.pathname === parsed.data.pathname);
    if (!file) return NextResponse.json({ ok: false, error: "Файл не найден." }, { status: 404 });
    await movePublicAudio(guard.supabase, file);
    return NextResponse.json({ ok: true });
  });
}
