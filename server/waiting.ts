import type { Issue } from "../shared/issues";
import type { WaitingItem } from "../shared/waiting";
import { type AgentInfo, issueOf } from "./agents";

// Claude's question tool. Other providers' questions carry Paseo's kind "question" instead
// (owner, 2026-12-13); every other pending request is a permission.
const QUESTION_TOOL = "AskUserQuestion";

/**
 * Waiting on you: one item per pending request of an agent with a valid issue label, in Paseo's
 * order, then the listed issues carrying the waiting label, newest created first.
 * `agents` is null when Paseo failed, `issues` when GitHub failed.
 */
export function waitingItems(agents: AgentInfo[] | null, issues: Issue[] | null, waitingLabel: string): WaitingItem[] {
  // Lower-cased: a label typed by hand may differ in case from GitHub's own URL.
  const byUrl = new Map((issues ?? []).map((i) => [i.url.toLowerCase(), i]));
  const items: WaitingItem[] = [];
  for (const agent of agents ?? []) {
    if (agent.pending.length === 0) continue;
    const issue = issueOf(agent);
    if (!issue) continue;
    const listed = byUrl.get(issue.url.toLowerCase());
    const repo = listed?.repo ?? issue.repo;
    const number = listed?.number ?? issue.number;
    const title = listed?.title ?? agent.title ?? "";
    const issueUrl = listed?.url ?? issue.url;
    for (const request of agent.pending) {
      const question = request.kind === "question" || request.name === QUESTION_TOOL;
      items.push({
        id: `${agent.id}:${request.id}`,
        kind: question ? "question" : "permission",
        repo,
        number,
        title,
        detail: question ? (request.question ?? request.title) : (request.title ?? request.name),
        agentId: agent.id,
        issueUrl,
      });
    }
  }
  const label = waitingLabel.toLowerCase();
  const labelled = (issues ?? [])
    .filter((i) => i.labels.some((l) => l.name.toLowerCase() === label))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  for (const i of labelled) {
    items.push({ id: `label:${i.url}`, kind: "label", repo: i.repo, number: i.number, title: i.title, detail: null, agentId: null, issueUrl: i.url });
  }
  return items;
}
