// Temporary limiter until the Neon migration. Counts live in this server
// instance's memory, so they reset on restart and are not shared between
// instances. The session ID comes from the client, so it is backed by an IP
// limit and an overall cap.
export const SESSION_LIMIT = 5;
const IP_LIMIT = 20;
const TOTAL_LIMIT = 200;
const WINDOW_MS = 24 * 60 * 60 * 1000;

const hits = new Map<string, number[]>();

export function checkItineraryRateLimit(
  sessionId: string,
  ip: string | null,
  now = Date.now()
): { allowed: boolean; resetAt: Date | null } {
  const cutoff = now - WINDOW_MS;
  for (const [key, times] of hits) {
    const recent = times.filter((time) => time > cutoff);
    if (recent.length) hits.set(key, recent);
    else hits.delete(key);
  }

  const limits: [string, number][] = [
    [`session:${sessionId}`, SESSION_LIMIT],
    ["total", TOTAL_LIMIT],
  ];
  if (ip) limits.push([`ip:${ip}`, IP_LIMIT]);

  const resetTimes = limits.flatMap(([key, limit]) => {
    const times = hits.get(key) ?? [];
    return times.length >= limit ? [times[0] + WINDOW_MS] : [];
  });
  if (resetTimes.length) {
    return { allowed: false, resetAt: new Date(Math.max(...resetTimes)) };
  }

  for (const [key] of limits) {
    hits.set(key, [...(hits.get(key) ?? []), now]);
  }
  return { allowed: true, resetAt: null };
}
