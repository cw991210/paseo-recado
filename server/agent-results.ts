// Ported from the issue-board web app's agent_results.py and waiting.py (#43).
import type { AgentResult } from "../shared/agent-results";
import type { Issue } from "../shared/issues";
import { type AgentInfo, issueOf } from "./agents";

/**
 * The Agent results lane: agents with an issue label that are idle, not archived and not waiting
 * on a request (the Waiting on you banner has those), on an issue still in the open search,
 * newest finished first. `issues` is the whole open search, status Done included, as the web app
 * matches open issues rather than the lanes. null when Paseo could not be read.
 */
export function agentResults(agents: AgentInfo[] | null, issues: Issue[]): AgentResult[] | null {
  if (agents === null) return null;
  // Lower-cased: a label typed by hand may differ in case from GitHub's own URL.
  const byUrl = new Map(issues.map((i) => [i.url.toLowerCase(), i]));
  const results: AgentResult[] = [];
  for (const agent of agents) {
    if (agent.status !== "idle" || agent.archivedAt || agent.pending.length > 0) continue;
    const link = issueOf(agent);
    const issue = link ? byUrl.get(link.url.toLowerCase()) : undefined;
    if (!issue) continue;
    results.push({
      agentId: agent.id,
      repo: issue.repo,
      number: issue.number,
      title: issue.title,
      issueUrl: issue.url,
      labels: issue.labels.map((l) => l.name),
      finishedAt: agent.updatedAt,
    });
  }
  // Newest first, by the instant (offsets may differ); an agent without a readable time last.
  const at = (r: AgentResult) => {
    const ms = r.finishedAt === null ? NaN : Date.parse(r.finishedAt);
    return Number.isNaN(ms) ? -Infinity : ms;
  };
  return results.sort((a, b) => at(b) - at(a));
}
