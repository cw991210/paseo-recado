/** "just now", "5 min ago", "3 h ago". */
export function relative(then: number, now: number): string {
  const minutes = Math.floor((now - then) / 60_000);
  if (!Number.isFinite(minutes) || minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours} h ago`;
}
