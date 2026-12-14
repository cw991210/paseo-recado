import { z } from "zod";

export const LabelSchema = z.object({ name: z.string(), color: z.string() });

// Another issue an issue points to: its parent or an issue blocking it.
export const IssueRefSchema = z.object({ repo: z.string(), number: z.number().int(), title: z.string() });
export type IssueRef = z.infer<typeof IssueRefSchema>;

export const IssueSchema = z.object({
  repo: z.string(),
  number: z.number().int(),
  title: z.string(),
  url: z.string(),
  createdAt: z.string(),
  status: z.string().nullable(),
  labels: z.array(LabelSchema),
  // At least one open issue blocks this one, by GitHub's own count.
  blocked: z.boolean(),
  // Open blockers among the first 20 blockers GitHub returns; blockedByCount is the full open
  // count, so the list can be shorter.
  blockedBy: z.array(IssueRefSchema),
  blockedByCount: z.number().int(),
  // null when the issue has no sub-issues.
  subIssues: z.object({ completed: z.number().int(), total: z.number().int() }).nullable(),
  parent: IssueRefSchema.nullable(),
});
export type Issue = z.infer<typeof IssueSchema>;

export const StatusGroupSchema = z.object({
  key: z.string(),
  name: z.string(),
  issues: z.array(IssueSchema),
});
export type StatusGroup = z.infer<typeof StatusGroupSchema>;

export const NO_STATUS_KEY = "no-status";
const DONE_KEY = "done";

// These groups come first, in this order. The base ones always show; the others only with issues.
// Any other status follows them alphabetically, also only with issues. Done is left out: closed
// work belongs to a later phase, so an open issue with status Done is dropped.
const LEADING: [key: string, name: string][] = [
  [NO_STATUS_KEY, "No status"],
  ["backlog", "Backlog"],
  ["todo", "Todo"],
  ["in progress", "In progress"],
  ["in review", "In review"],
];
const BASE_KEYS = new Set(["todo", "in progress", "in review"]);

export function groupByStatus(issues: Issue[]): StatusGroup[] {
  const leading = new Map(LEADING.map(([key, name]) => [key, { key, name, issues: [] as Issue[] }]));
  const others = new Map<string, StatusGroup>();
  for (const issue of issues) {
    // Status names match case-insensitively; an unknown status keeps the first spelling seen.
    const key = issue.status === null ? NO_STATUS_KEY : issue.status.toLowerCase();
    if (key === DONE_KEY) continue;
    let group = leading.get(key) ?? others.get(key);
    if (!group) {
      group = { key, name: issue.status ?? "", issues: [] };
      others.set(key, group);
    }
    group.issues.push(issue);
  }
  const sortedOthers = [...others.keys()].sort().map((key) => others.get(key)!);
  return [...leading.values(), ...sortedOthers].filter((g) => g.issues.length > 0 || BASE_KEYS.has(g.key));
}
