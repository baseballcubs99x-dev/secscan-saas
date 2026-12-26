const SCAN_PAGE = /^\/scan\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** The sign-in page's link for someone who should come back to their scan afterwards. */
export function signInLink(scanId: string): string {
  return `/account?next=${encodeURIComponent(`/scan/${scanId}`)}`;
}

/**
 * Where to go after signing in, from the page's query string. Only ever one of
 * our own scan pages: anyone can write a link to /account, so any other value
 * could send a customer to a fake site right after they sign in.
 */
export function returnPath(search: string): string | null {
  const next = new URLSearchParams(search).get("next");
  return next && SCAN_PAGE.test(next) ? next : null;
}
