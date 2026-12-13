import type { AgentRow } from "../shared/board";

export type AgentInfo = {
  id: string;
  title: string | null;
  archivedAt: string | null;
  labels: Record<string, string>;
  status: string;
  updatedAt: string | null;
  // The agent has a pending permission or question.
  waiting: boolean;
};



// The label agents carry for the issue they work on: issue=<issue url>.
const ISSUE_LABEL = "issue";
const ISSUE_URL = /^https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/issues\/\d+$/i;

/** Unarchived agents per issue, newest first, keyed by the lower-cased issue URL. */
export function agentsByIssue(agents: AgentInfo[]): Record<string, AgentRow[]> {
  const byIssue: Record<string, AgentRow[]> = {};
  for (const agent of agents) {
    if (agent.archivedAt) continue;
    const url = agent.labels[ISSUE_LABEL];
    if (typeof url !== "string" || !ISSUE_URL.test(url)) continue;
    const key = url.toLowerCase();
    (byIssue[key] ??= []).push({
      id: agent.id,
      title: agent.title,
      status: agent.waiting ? "waiting" : agent.status,
      updatedAt: agent.updatedAt,
    });
  }
  for (const rows of Object.values(byIssue)) rows.sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
  return byIssue;
}

type AgentPage = {
  entries: {
    agent: {
      id: string;
      title?: string | null;
      archivedAt?: string | null;
      labels?: Record<string, string>;
      status?: string;
      updatedAt?: string | null;
      pendingPermissions?: unknown[];
    };
  }[];
  pageInfo: { hasMore: boolean; nextCursor: string | null };
};

/**
 * One page of the daemon's agent list. Background agents count too: Paseo leaves them out
 * unless asked, and an agent on an issue may run in the background.
 */
export function agentListOptions(cursor: string | undefined) {
  return {
    includeBackground: true,
    filter: { includeBackground: true },
    page: cursor === undefined ? { limit: 200 } : { limit: 200, cursor },
  };
}

/** Every agent the daemon lists, following its pages. */
export async function readAgents(listPage: (cursor: string | undefined) => Promise<AgentPage>): Promise<AgentInfo[]> {
  const agents: AgentInfo[] = [];
  let cursor: string | undefined;
  do {
    const page = await listPage(cursor);
    for (const { agent } of page.entries) {
      agents.push({
        id: agent.id,
        title: agent.title ?? null,
        archivedAt: agent.archivedAt ?? null,
        labels: agent.labels ?? {},
        status: agent.status ?? "unknown",
        updatedAt: agent.updatedAt ?? null,
        waiting: (agent.pendingPermissions?.length ?? 0) > 0,
      });
    }
    cursor = page.pageInfo.hasMore && page.pageInfo.nextCursor ? page.pageInfo.nextCursor : undefined;
  } while (cursor !== undefined);
  return agents;
}
