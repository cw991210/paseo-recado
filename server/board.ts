import type { Board, ProjectRow } from "../shared/board";
import { DONE_KEY, groupByStatus } from "../shared/issues";
import { type AgentInfo, agentsByIssue } from "./agents";
import type { ProjectRepos } from "./repos";
import type { ClosedSearchResult, GitHubFailure, SearchResult } from "./github";
import { DEFAULT_WAITING_LABEL } from "../shared/waiting";
import { waitingItems } from "./waiting";
import { agentResults } from "./agent-results";

export type BoardDeps = {
  search: () => Promise<SearchResult>;
  // Issues closed in the last 7 days, for Done; run at the same time as `search`.
  searchClosed: () => Promise<ClosedSearchResult>;
  listAgents: () => Promise<AgentInfo[]>;
  listProjects: () => Promise<ProjectRepos>;
  // The waiting label's name from settings.
  waitingLabel: () => Promise<string>;
  now: () => Date;
};

export async function readBoard(deps: BoardDeps): Promise<Board> {
  const [search, closed, agents, projects, label] = await Promise.all([
    deps.search(),
    deps.searchClosed(),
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
  if (!search.ok || !closed.ok) {
    return { ok: false, failure: firstFailure(search, closed), waiting: waitingItems(agents, null, label) };
  }
  const groups = groupByStatus(search.issues, closed.issues, closed.hidden);
  // Done is listed but not counted as shown.
  const open = groups.filter((g) => g.key !== DONE_KEY).flatMap((g) => g.issues);
  // The open search's issues, less any closed between the two searches: waiting labels and agent
  // results take these, open issues with status Done included, as in the web app.
  const closedUrls = new Set([...closed.issues.map((i) => i.url), ...closed.hidden].map((url) => url.toLowerCase()));
  const openIssues = search.issues.filter((i) => !closedUrls.has(i.url.toLowerCase()));
  return {
    ok: true,
    groups,
    agents: agents === null ? null : agentsByIssue(agents),
    projects: projects === null ? null : projectsOnBoard(groups.flatMap((g) => g.issues.map((i) => i.repo)), projects),
    shown: open.length,
    total: search.total,
    capped: search.capped,
    fetchedAt: deps.now().toISOString(),
    // Only issues on the list, so tapping a label item always finds its page.
    waiting: waitingItems(agents, openIssues, label),
    agentResults: agentResults(agents, openIssues),
  };
}

// A missing or signed-out gh first, as the web app reports a rejected token first; then the open
// search's failure, then the closed search's.
function firstFailure(...results: ({ ok: true } | { ok: false; failure: GitHubFailure })[]): GitHubFailure {
  const failures = results.flatMap((r) => (r.ok ? [] : [r.failure]));
  return failures.find((f) => f === "gh_missing" || f === "gh_signed_out") ?? failures[0];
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
