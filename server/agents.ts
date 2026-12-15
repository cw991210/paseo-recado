import type { AgentRow } from "../shared/board";

export type AgentInfo = {
  id: string;
  title: string | null;
  archivedAt: string | null;
  labels: Record<string, string>;
  status: string;
  updatedAt: string | null;
  // Paseo's provider id ("claude", "codex", ...); null when the daemon gave none.
  provider: string | null;
  // Pending permissions and questions, in Paseo's order.
  pending: PendingRequest[];
};

export type PendingRequest = {
  id: string;
  // The tool asking, e.g. "AskUserQuestion" or "Bash".
  name: string;
  // Paseo's kind ("question", "tool", ...); null when Paseo gave none.
  kind: string | null;
  title: string | null;
  // The first question's text, when the request carries AskUserQuestion's input.
  question: string | null;
};

// The label agents carry for the issue they work on: issue=<issue url>.
const ISSUE_LABEL = "issue";
// Owner: letters, digits, "-", and "_" (managed-user accounts). Repository: letters, digits,
// ".", "_", "-", but not the path segments "." or "..".
const ISSUE_URL = /^https:\/\/github\.com\/([A-Za-z0-9_-]+)\/(?!\.\.?\/)([A-Za-z0-9._-]+)\/issues\/(\d+)$/i;

/** The issue an agent works on, from its issue=<url> label; null when missing or malformed. */
export function issueOf(agent: AgentInfo): { url: string; repo: string; number: number } | null {
  const url = agent.labels[ISSUE_LABEL];
  const match = typeof url === "string" ? ISSUE_URL.exec(url) : null;
  if (!match) return null;
  const number = Number(match[3]);
  // An out-of-range number would fail the board's schema and blank the whole list.
  if (!Number.isSafeInteger(number) || number < 1) return null;
  return { url, repo: `${match[1]}/${match[2]}`, number };
}

/** Unarchived agents per issue, newest first, keyed by the lower-cased issue URL. */
export function agentsByIssue(agents: AgentInfo[]): Record<string, AgentRow[]> {
  const byIssue: Record<string, AgentRow[]> = {};
  for (const agent of agents) {
    if (agent.archivedAt) continue;
    const issue = issueOf(agent);
    if (!issue) continue;
    const key = issue.url.toLowerCase();
    (byIssue[key] ??= []).push({
      id: agent.id,
      title: agent.title,
      status: agent.pending.length > 0 ? "waiting" : agent.status,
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
      provider?: string;
      pendingPermissions?: RawRequest[];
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
        provider: agent.provider ?? null,
        pending: (agent.pendingPermissions ?? []).map(toPending),
      });
    }
    cursor = page.pageInfo.hasMore && page.pageInfo.nextCursor ? page.pageInfo.nextCursor : undefined;
  } while (cursor !== undefined);
  return agents;
}

type RawRequest = { id?: string; name?: string; kind?: string; title?: string; input?: Record<string, unknown> };

function toPending(request: RawRequest, index: number): PendingRequest {
  return {
    id: request.id ?? String(index),
    name: request.name ?? "unknown",
    kind: request.kind ?? null,
    title: request.title ?? null,
    question: firstQuestion(request.input),
  };
}

function firstQuestion(input: Record<string, unknown> | undefined): string | null {
  const questions = input?.questions;
  if (!Array.isArray(questions)) return null;
  const first: unknown = questions[0];
  if (typeof first !== "object" || first === null) return null;
  const text = (first as { question?: unknown }).question;
  return typeof text === "string" && text.trim() !== "" ? text : null;
}
