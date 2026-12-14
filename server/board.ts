import type { Board, ProjectRow } from "../shared/board";
import { groupByStatus } from "../shared/issues";
import { type AgentInfo, agentsByIssue } from "./agents";
import type { ProjectRepos } from "./repos";
import type { SearchResult } from "./github";
import { DEFAULT_WAITING_LABEL } from "../shared/waiting";
import { waitingItems } from "./waiting";
import { agentResults } from "./agent-results";

export type BoardDeps = {
  search: () => Promise<SearchResult>;
  listAgents: () => Promise<AgentInfo[]>;
  listProjects: () => Promise<ProjectRepos>;
  // The waiting label's name from settings.
  waitingLabel: () => Promise<string>;
  now: () => Date;
};

export async function readBoard(deps: BoardDeps): Promise<Board> {
  const [search, agents, projects, label] = await Promise.all([
    deps.search(),
    // Agents are extra: without them the issues still show, and the page says agents are unknown.
    deps.listAgents().catch((error: unknown) => {
      // The error's text may carry agent titles or paths; log only its kind.
      console.error(`[recado] Could not list Paseo agents (${error instanceof Error ? error.name : typeof error})`);
      return null;
    }),
    // Without projects the page cannot tell registered from unregistered: say "unknown", not "none".
    deps.listProjects().catch((error: unknown) => {
      console.error(`[recado] Could not list Paseo projects (${error instanceof Error ? error.name : typeof error})`);
      return null;
    }),
    deps.waitingLabel().catch((error: unknown) => {
      console.error(`[recado] Could not read Recado's settings (${error instanceof Error ? error.name : typeof error})`);
      return DEFAULT_WAITING_LABEL;
    }),
  ]);
  if (!search.ok) return { ok: false, failure: search.failure, waiting: waitingItems(agents, null, label) };
  const groups = groupByStatus(search.issues);
  return {
    ok: true,
    groups,
    agents: agents === null ? null : agentsByIssue(agents),
    projects: projects === null ? null : projectsOnBoard(groups.flatMap((g) => g.issues.map((i) => i.repo)), projects),
    shown: groups.reduce((n, g) => n + g.issues.length, 0),
    total: search.total,
    capped: search.capped,
    fetchedAt: deps.now().toISOString(),
    // Only issues on screen, so tapping a label item always finds its page.
    waiting: waitingItems(agents, groups.flatMap((g) => g.issues), label),
    agentResults: agentResults(agents, search.issues),
  };
}

// Only repositories on the board, and only ids and names: folder paths stay on the daemon. A
// repository without a match is left out (unknown) when some folder could not be checked.
function projectsOnBoard(repos: string[], projects: ProjectRepos): Record<string, ProjectRow[]> {
  const out: Record<string, ProjectRow[]> = {};
  for (const repo of repos) {
    const key = repo.toLowerCase();
    if (key in out) continue;
    const found = projects.byRepo.get(key) ?? [];
    if (found.length === 0 && projects.incomplete) continue;
    out[key] = found.map((p) => ({ id: p.id, name: p.name }));
  }
  return out;
}
