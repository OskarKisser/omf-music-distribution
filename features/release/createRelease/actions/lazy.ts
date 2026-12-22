/** Для экранов вне мастера: код черновика и схемы подгружаются по нажатию, а не вместе со списком. */
export async function resumeDraftFromRelease(releaseId: string): Promise<string | null> {
  return (await import("./resume")).resumeDraftFromRelease(releaseId);
}

export async function reopenRejectedRelease(releaseId: string): Promise<string | null> {
  return (await import("./resume")).reopenRejectedRelease(releaseId);
}
