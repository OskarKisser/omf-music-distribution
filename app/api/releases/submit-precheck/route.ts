import { NextResponse } from "next/server";
import { z } from "zod";
import type { NextRequest } from "next/server";
import { resolveReleaseActor } from "@/lib/api/resolve-submit-actor";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import {
  isReleaseActorOwner,
  type ReleaseActor
} from "@/lib/release-ownership.server";
import { RELEASE_TYPE_VALUES, type ReleaseType } from "@/lib/db-enums";
import {
  collectReleaseArtistLinkErrors,
  validateMetadata,
  type ReleaseMetadata
} from "@/lib/metadata-validator";
import { parseArtistLinksFromJson } from "@/lib/artist-links";
import { parsePerformanceLanguage } from "@/lib/performance-language";
import { collectSubmitProblems } from "@/lib/submit-requirements";
import { rejectIfTooMany } from "@/lib/api/actor-rate-limit";

const bodySchema = z.object({
  releaseId: z.string().uuid(),
  clientRequestId: z.string().uuid(),
  declaredTrackCount: z.number().int().min(1)
});

function releaseTypeTrackRuleMessage(releaseType: ReleaseType, count: number): string | null {
  if (releaseType === "single") {
    return count === 1 ? null : "Для single должен быть ровно один трек.";
  }
  if (releaseType === "ep" || releaseType === "album") {
    return count >= 2 ? null : "Для EP или альбома нужно не менее двух треков.";
  }
  return null;
}

async function handleSubmitPrecheck(request: NextRequest, actor: ReleaseActor): Promise<Response> {
  const admin = createSupabaseAdmin();
  if (!admin) {
    console.error("[releases/submit-precheck] missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
    return NextResponse.json({ ok: false, error: "Server misconfigured" }, { status: 503 });
  }

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: "Некорректное тело запроса." },
      { status: 400 }
    );
  }

  const { releaseId, clientRequestId, declaredTrackCount } = parsed.data;

  const { data: releaseRow, error: relErr } = await admin
    .from("releases")
    .select(
      "id, user_id, telegram_id, user_uuid, client_request_id, release_type, artist_name, title, track_name, performance_language, artist_links, genre, release_date, artwork_url, author_full_name, music_author, license_type, explicit"
    )
    .eq("id", releaseId)
    .maybeSingle();

  if (relErr) {
    console.error("[releases/submit-precheck] releases:", relErr.message);
    return NextResponse.json({ ok: false, error: "Не удалось загрузить релиз." }, { status: 500 });
  }

  if (!releaseRow) {
    return NextResponse.json({ ok: false, error: "Релиз не найден." }, { status: 404 });
  }

  const rowObj = releaseRow as Record<string, unknown>;
  if (!(await isReleaseActorOwner(admin, rowObj, actor))) {
    return NextResponse.json({ ok: false, error: "Нет доступа к этому релизу." }, { status: 403 });
  }

  if (releaseRow.client_request_id !== clientRequestId) {
    return NextResponse.json(
      { ok: false, error: "Идентификатор запроса не совпадает с релизом." },
      { status: 400 }
    );
  }

  const releaseType = releaseRow.release_type as ReleaseType;
  if (!RELEASE_TYPE_VALUES.includes(releaseType)) {
    return NextResponse.json({ ok: false, error: "Неизвестный тип релиза." }, { status: 400 });
  }

  const { count: dbCount, error: cntErr } = await admin
    .from("tracks")
    .select("*", { count: "exact", head: true })
    .eq("release_id", releaseId);

  if (cntErr) {
    console.error("[releases/submit-precheck] tracks count:", cntErr.message);
    return NextResponse.json({ ok: false, error: "Не удалось проверить треки." }, { status: 500 });
  }

  const n = dbCount ?? 0;
  if (n !== declaredTrackCount) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Число загруженных треков не совпадает с данными релиза. Обновите страницу и попробуйте снова."
      },
      { status: 400 }
    );
  }

  const typeMsg = releaseTypeTrackRuleMessage(releaseType, n);
  if (typeMsg) {
    return NextResponse.json({ ok: false, error: typeMsg }, { status: 400 });
  }

  const { data: trackRows, error: trErr } = await admin
    .from("tracks")
    .select("title, index, file_path, explicit")
    .eq("release_id", releaseId)
    .order("index", { ascending: true });

  if (trErr) {
    console.error("[releases/submit-precheck] tracks titles:", trErr.message);
    return NextResponse.json({ ok: false, error: "Не удалось загрузить названия треков." }, { status: 500 });
  }

  const row = releaseRow as {
    artist_name?: string | null;
    title?: string | null;
    track_name?: string | null;
    performance_language?: string | null;
    artist_links?: unknown;
  };

  const meta: ReleaseMetadata = {
    primaryArtist: String(row.artist_name ?? "").trim(),
    releaseTitle: String(row.title ?? row.track_name ?? "").trim(),
    trackTitles: (trackRows ?? []).map((r) => String((r as { title: string }).title ?? "")),
    language: parsePerformanceLanguage(row.performance_language),
    releaseArtistLinks: parseArtistLinksFromJson(row.artist_links)
  };

  const dsp = validateMetadata(meta);
  if (!dsp.isValid) {
    return NextResponse.json(
      {
        ok: false,
        error:
          dsp.errors[0] ??
          "Метаданные не соответствуют требованиям площадок. Исправьте названия и повторите отправку.",
        details: dsp.errors
      },
      { status: 400 }
    );
  }

  const problems = collectSubmitProblems(rowObj, trackRows ?? []);
  if (problems.length > 0) {
    return NextResponse.json({ ok: false, error: problems[0], details: problems }, { status: 400 });
  }

  const linkErrors = collectReleaseArtistLinkErrors(meta.releaseArtistLinks);
  if (linkErrors.length > 0) {
    return NextResponse.json(
      {
        ok: false,
        error:
          linkErrors[0] ??
          "Проверьте ссылки на профили артиста (необходим корректный https://…).",
        details: linkErrors
      },
      { status: 400 }
    );
  }

  return NextResponse.json({ ok: true });
}

export async function POST(request: NextRequest): Promise<Response> {
  const actor = await resolveReleaseActor(request);
  if (!actor) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const limited = await rejectIfTooMany(actor, "submit");
  if (limited) return limited;
  return handleSubmitPrecheck(request, actor);
}
