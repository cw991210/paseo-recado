import type { Issue } from "../shared/issues";

export function issue(over: Partial<Issue> & { number: number }): Issue {
  const repo = over.repo ?? "octo-org/widgets";
  return {
    repo,
    title: `Issue ${over.number}`,
    url: `https://github.com/${repo}/issues/${over.number}`,
    createdAt: "2026-01-01T00:00:00Z",
    closedAt: null,
    status: null,
    labels: [],
    blocked: false,
    blockedBy: [],
    blockedByCount: 0,
    subIssues: null,
    parent: null,
    ...over,
  };
}
