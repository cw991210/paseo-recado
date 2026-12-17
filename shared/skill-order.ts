/** The destination is the final index. Preserve identity when there is nothing to save. */
export function moveSkill(skills: string[], from: number, to: number): string[] {
  if (from === to || from < 0 || from >= skills.length || to < 0 || to >= skills.length) return skills;
  const next = skills.slice();
  next.splice(from, 1);
  next.splice(to, 0, skills[from]);
  return next;
}

export type ChipBox = { x: number; y: number; width: number; height: number };
export const CHIP_GAP = 8;

export function dropIndex(boxes: ChipBox[], x: number, y: number): number {
  const pad = CHIP_GAP / 2;
  return boxes.findIndex((b) => b && x >= b.x - pad && x < b.x + b.width + pad && y >= b.y - pad && y < b.y + b.height + pad);
}

/** -1 means submit the typed name, even if there are suggestions. */
export function stepSuggestion(index: number, key: "ArrowUp" | "ArrowDown", count: number): number {
  return Math.max(-1, Math.min(count - 1, index + (key === "ArrowUp" ? -1 : 1)));
}
