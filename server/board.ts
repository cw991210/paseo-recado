import type { Board } from "../shared/board";
import { groupByStatus } from "../shared/issues";
import { type AgentInfo, agentCounts } from "./agents";
import type { SearchResult } from "./github";

export type BoardDeps = {
  search: () => Promise<SearchResult>;
  listAgents: () => Promise<AgentInfo[]>;
  now: () => Date;
};

export async function readBoard(deps: BoardDeps): Promise<Board> {
  const [search, agents] = await Promise.all([
    deps.search(),
    // Agent counts are extra: without them the issues still show.
    deps.listAgents().catch((error: unknown) => {
      // The error's text may carry agent titles or paths; log only its kind.
      console.error(`[recado] Could not list Paseo agents (${error instanceof Error ? error.name : typeof error})`);
      return [] as AgentInfo[];
    }),
  ]);
  if (!search.ok) return { ok: false, failure: search.failure };
  const groups = groupByStatus(search.issues);
  return {
    ok: true,
    groups,
    agentCounts: agentCounts(agents),
    shown: groups.reduce((n, g) => n + g.issues.length, 0),
    total: search.total,
    capped: search.capped,
    fetchedAt: deps.now().toISOString(),
  };
}
