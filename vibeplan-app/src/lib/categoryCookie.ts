// A cookie, not localStorage, so the server can send the right deals in the first HTML.
export const CATEGORY_COOKIE = "vibeplan-category";

const ONE_YEAR_SECONDS = 31_536_000;

export function readCategoryCookie() {
  const prefix = `${CATEGORY_COOKIE}=`;
  const cookie = document.cookie.split("; ").find((c) => c.startsWith(prefix));
  return cookie ? decodeURIComponent(cookie.slice(prefix.length)) : null;
}

export function writeCategoryCookie(category: string) {
  document.cookie = `${CATEGORY_COOKIE}=${encodeURIComponent(category)}; path=/; max-age=${ONE_YEAR_SECONDS}; samesite=lax`;
}
