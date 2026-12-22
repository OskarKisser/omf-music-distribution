/**
 * Ссылки из карточек бота в мини-приложение: `startapp=r_<id>` — релиз артиста,
 * `startapp=a_<id>` — релиз в админке, `startapp=n_<id>` — новый релиз с данными прошлого,
 * `startapp=pitching` и `startapp=promo` — эти разделы. Доступ к экрану всё равно проверяет сам экран и API.
 */
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const RE = new RegExp(`^([ran])_(${UUID})$`, "i");

export function widgetDeepLinkPath(startParam: string | null | undefined, isAdmin: boolean): string | null {
  const param = startParam?.trim() ?? "";
  if (param === "pitching" || param === "promo") return `/${param}`;
  const m = RE.exec(param);
  if (!m) return null;
  const id = m[2].toLowerCase();
  const kind = m[1].toLowerCase();
  if (kind === "r") return `/release/${id}`;
  if (kind === "n") return `/create/metadata?from=${id}`;
  return isAdmin ? `/admin/release/${id}` : null;
}
