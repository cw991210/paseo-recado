/** "just now", "5 min ago", "3 h ago". */
export function relative(then: number, now: number): string {
  const minutes = Math.floor((now - then) / 60_000);
  if (!Number.isFinite(minutes) || minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours} h ago`;
}

/** "closed 1 h ago", "closed 3 days ago"; "status Done" for an open issue with that status. */
export function closedText(closedAt: string | null, now: number): string {
  if (closedAt === null) return "status Done";
  const minutes = Math.floor((now - Date.parse(closedAt)) / 60_000);
  if (!Number.isFinite(minutes)) return "closed";
  if (minutes < 1) return "closed just now";
  if (minutes < 60) return `closed ${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `closed ${hours} h ago`;
  const days = Math.floor(hours / 24);
  return `closed ${days} day${days > 1 ? "s" : ""} ago`;
}
