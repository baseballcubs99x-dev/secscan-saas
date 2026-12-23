/**
 * TODO(Noah): pull today's launches from Product Hunt's public API/page.
 * Return { name, url, makerContactHint? }[]. Public data only.
 */
export interface Launch {
  name: string;
  url: string;
  /** Public address for the founder, if we have one. */
  contactEmail?: string;
}

export async function getTodaysProductHuntLaunches(): Promise<Launch[]> {
  return [];
}
